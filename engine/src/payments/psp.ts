// PSP — real money movement.
//
// The ledger (wallets.ts / 0004) has always been correct; what was missing is
// an actual processor. This is the piece that authorizes a card before the
// ride, captures the true fare after it, and refunds when ops says so.
//
// Flow (the same one Uber uses, and the one that prevents unpaid rides):
//   request  → AUTHORIZE a hold for the quoted fare (+ buffer)
//   complete → CAPTURE the final fare (<= authorized) — usually less
//   cancel   → VOID the hold, rider is charged nothing
//   dispute  → REFUND part or all, after the fact
//
// PANs never touch our servers: the app tokenizes via the PSP SDK and we only
// ever hold a token. Every call carries an idempotency key so a retry after a
// network blip can never double-charge.

import { round3 } from '../domain/util.ts';

export type IntentStatus =
  | 'requires_auth' | 'authorized' | 'captured' | 'voided' | 'refunded' | 'failed';

export interface PaymentIntent {
  id: string;
  rideId: string;
  userId: string;
  /** Held at authorization. */
  authorizedAmount: number;
  /** Taken at capture. Never exceeds authorizedAmount. */
  capturedAmount: number;
  refundedAmount: number;
  currency: 'JOD';
  status: IntentStatus;
  method: 'card' | 'apple_pay' | 'cliq';
  /** PSP-side reference for reconciliation. */
  pspRef: string | null;
  failureReason: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AuthorizeRequest {
  rideId: string;
  userId: string;
  amount: number;
  currency: 'JOD';
  method: 'card' | 'apple_pay' | 'cliq';
  /** Token from the PSP SDK — never a card number. */
  paymentToken: string;
  idempotencyKey: string;
}

export interface PspResponse {
  ok: boolean;
  pspRef?: string;
  failureReason?: string;
}

/** What a real processor (HyperPay, Stripe, Telr…) must implement. */
export interface PspAdapter {
  authorize(req: AuthorizeRequest): Promise<PspResponse>;
  capture(pspRef: string, amount: number, idempotencyKey: string): Promise<PspResponse>;
  voidAuth(pspRef: string, idempotencyKey: string): Promise<PspResponse>;
  refund(pspRef: string, amount: number, idempotencyKey: string): Promise<PspResponse>;
}

/** Test/dev processor. Declines any token containing 'decline'. */
export class MockPspAdapter implements PspAdapter {
  readonly calls: Array<{ op: string; ref?: string; amount?: number }> = [];
  private seq = 0;
  async authorize(req: AuthorizeRequest): Promise<PspResponse> {
    this.calls.push({ op: 'authorize', amount: req.amount });
    if (req.paymentToken.includes('decline')) {
      return { ok: false, failureReason: 'card_declined' };
    }
    this.seq += 1;
    return { ok: true, pspRef: `psp_${this.seq}` };
  }
  async capture(ref: string, amount: number): Promise<PspResponse> {
    this.calls.push({ op: 'capture', ref, amount });
    return { ok: true, pspRef: ref };
  }
  async voidAuth(ref: string): Promise<PspResponse> {
    this.calls.push({ op: 'void', ref });
    return { ok: true, pspRef: ref };
  }
  async refund(ref: string, amount: number): Promise<PspResponse> {
    this.calls.push({ op: 'refund', ref, amount });
    return { ok: true, pspRef: ref };
  }
}

export class PspError extends Error {
  readonly code: string;
  constructor(code: string, message?: string) {
    super(message ?? code);
    this.code = code;
    this.name = 'PspError';
  }
}

/** Extra headroom on the hold so waiting time / a detour never fails capture. */
export const AUTH_BUFFER = 1.25;

export class PaymentService {
  private readonly adapter: PspAdapter;
  private readonly nowMs: () => number;
  private intents = new Map<string, PaymentIntent>();
  private byRide = new Map<string, string>();
  /** idempotencyKey → intentId, so retries return the original result. */
  private idem = new Map<string, string>();
  private seq = 0;

  constructor(adapter: PspAdapter, opts?: { nowMs?: () => number }) {
    this.adapter = adapter;
    this.nowMs = opts?.nowMs ?? (() => Date.now());
  }

  /** Hold funds before the chauffeur is dispatched. */
  async authorize(req: AuthorizeRequest): Promise<PaymentIntent> {
    const prior = this.idem.get(req.idempotencyKey);
    if (prior) return { ...(this.intents.get(prior) as PaymentIntent) };
    if (!(req.amount > 0)) throw new PspError('INVALID_AMOUNT');

    const hold = round3(req.amount * AUTH_BUFFER);
    const res = await this.adapter.authorize({ ...req, amount: hold });
    this.seq += 1;
    const intent: PaymentIntent = {
      id: `pi_${this.seq}`,
      rideId: req.rideId,
      userId: req.userId,
      authorizedAmount: res.ok ? hold : 0,
      capturedAmount: 0,
      refundedAmount: 0,
      currency: req.currency,
      status: res.ok ? 'authorized' : 'failed',
      method: req.method,
      pspRef: res.pspRef ?? null,
      failureReason: res.failureReason ?? null,
      createdAtMs: this.nowMs(),
      updatedAtMs: this.nowMs(),
    };
    this.intents.set(intent.id, intent);
    this.byRide.set(req.rideId, intent.id);
    this.idem.set(req.idempotencyKey, intent.id);
    if (!res.ok) throw new PspError(res.failureReason ?? 'AUTHORIZATION_FAILED');
    return { ...intent };
  }

  /** Take the true fare at ride completion. */
  async capture(rideId: string, finalAmount: number, idempotencyKey: string): Promise<PaymentIntent> {
    const intent = this.mustIntent(rideId);
    if (intent.status === 'captured') return { ...intent };
    if (intent.status !== 'authorized') throw new PspError('NOT_AUTHORIZED');
    if (finalAmount > intent.authorizedAmount) {
      // Never capture more than the rider agreed to hold.
      throw new PspError('CAPTURE_EXCEEDS_AUTHORIZATION');
    }
    const res = await this.adapter.capture(intent.pspRef as string, finalAmount, idempotencyKey);
    if (!res.ok) {
      intent.status = 'failed';
      intent.failureReason = res.failureReason ?? 'capture_failed';
      intent.updatedAtMs = this.nowMs();
      throw new PspError(intent.failureReason);
    }
    intent.capturedAmount = round3(finalAmount);
    intent.status = 'captured';
    intent.updatedAtMs = this.nowMs();
    return { ...intent };
  }

  /** Ride cancelled before it ran — release the hold, charge nothing. */
  async voidAuthorization(rideId: string, idempotencyKey: string): Promise<PaymentIntent> {
    const intent = this.mustIntent(rideId);
    if (intent.status === 'voided') return { ...intent };
    if (intent.status !== 'authorized') throw new PspError('NOT_AUTHORIZED');
    const res = await this.adapter.voidAuth(intent.pspRef as string, idempotencyKey);
    if (!res.ok) throw new PspError(res.failureReason ?? 'void_failed');
    intent.status = 'voided';
    intent.authorizedAmount = 0;
    intent.updatedAtMs = this.nowMs();
    return { ...intent };
  }

  /** Ops-issued refund, whole or partial. */
  async refund(rideId: string, amount: number, idempotencyKey: string): Promise<PaymentIntent> {
    const intent = this.mustIntent(rideId);
    if (intent.status !== 'captured' && intent.status !== 'refunded') {
      throw new PspError('NOTHING_TO_REFUND');
    }
    const remaining = round3(intent.capturedAmount - intent.refundedAmount);
    if (amount > remaining) throw new PspError('REFUND_EXCEEDS_CAPTURE');
    const res = await this.adapter.refund(intent.pspRef as string, amount, idempotencyKey);
    if (!res.ok) throw new PspError(res.failureReason ?? 'refund_failed');
    intent.refundedAmount = round3(intent.refundedAmount + amount);
    intent.status = 'refunded';
    intent.updatedAtMs = this.nowMs();
    return { ...intent };
  }

  intentFor(rideId: string): PaymentIntent | null {
    const id = this.byRide.get(rideId);
    return id ? { ...(this.intents.get(id) as PaymentIntent) } : null;
  }

  /** Webhook reconciliation — the PSP is the source of truth for status. */
  reconcile(pspRef: string, status: IntentStatus, capturedAmount?: number): boolean {
    for (const intent of this.intents.values()) {
      if (intent.pspRef !== pspRef) continue;
      intent.status = status;
      if (capturedAmount != null) intent.capturedAmount = round3(capturedAmount);
      intent.updatedAtMs = this.nowMs();
      return true;
    }
    return false;
  }

  private mustIntent(rideId: string): PaymentIntent {
    const id = this.byRide.get(rideId);
    const intent = id ? this.intents.get(id) : null;
    if (!intent) throw new PspError('NO_PAYMENT_INTENT');
    return intent;
  }
}
