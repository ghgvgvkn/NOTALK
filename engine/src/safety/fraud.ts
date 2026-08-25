// FRAUD & ABUSE — the defences you need before real money moves.
//
// Four attack surfaces, each with its own detector:
//   1. GPS SPOOFING     — a driver "arrives" without driving, or teleports to
//                         the front of a queue. Caught by physics: impossible
//                         speed, mock-provider flags, frozen or too-perfect fixes.
//   2. COLLUSION        — a rider and a driver farm the silence bonus with fake
//                         short rides, or cancel-after-arrive for the no-show fee.
//   3. PAYMENT ABUSE    — card testing (many declines fast), stolen-card velocity.
//   4. FAKE ACCOUNTS    — one device minting many riders to reuse promo codes.
//
// Everything returns RiskFlags with a score; the RiskEngine sums them into one
// decision: allow / review / block. Nothing is auto-punished — high risk opens
// a case for a human in the control room, because a false ban costs a driver
// their income.

import type { LatLng } from '../domain/types.ts';
import { haversineM, round3 } from '../domain/util.ts';

export type RiskSeverity = 'low' | 'medium' | 'high' | 'critical';
export type RiskDecision = 'allow' | 'review' | 'block';

export interface RiskFlag {
  code: string;
  severity: RiskSeverity;
  subject: string;
  detail: string;
  score: number;
  atMs: number;
}

const SEVERITY_SCORE: Record<RiskSeverity, number> = {
  low: 5, medium: 15, high: 35, critical: 60,
};

function flag(code: string, severity: RiskSeverity, subject: string, detail: string, atMs: number): RiskFlag {
  return { code, severity, subject, detail, score: SEVERITY_SCORE[severity], atMs };
}

// ── 1 · GPS integrity ──────────────────────────────────────────────
export interface GpsPing {
  atMs: number;
  location: LatLng;
  /** Reported horizontal accuracy in metres. */
  accuracyM?: number;
  /** OS flag: the fix came from a mock-location provider. */
  mocked?: boolean;
}

export interface GpsRules {
  /** Above this ground speed between fixes, the jump is not physically possible. */
  maxSpeedKmh: number;
  /** A fix claiming better accuracy than this is fabricated — real GNSS never does. */
  minPlausibleAccuracyM: number;
  /** Identical coordinates for this many consecutive fixes while "driving" = frozen. */
  frozenFixes: number;
}

export const DEFAULT_GPS_RULES: GpsRules = {
  maxSpeedKmh: 160,
  minPlausibleAccuracyM: 1,
  frozenFixes: 6,
};

/** Physics-based location checks. Runs server-side on the driver's ping stream. */
export function detectSpoofing(
  subject: string,
  pings: GpsPing[],
  rules: GpsRules = DEFAULT_GPS_RULES,
): RiskFlag[] {
  const flags: RiskFlag[] = [];
  if (pings.length === 0) return flags;

  let frozen = 0;
  for (let i = 0; i < pings.length; i++) {
    const p = pings[i];

    if (p.mocked) {
      flags.push(flag('gps_mock_provider', 'critical', subject,
        'Location reported by a mock provider', p.atMs));
    }
    if (p.accuracyM != null && p.accuracyM < rules.minPlausibleAccuracyM) {
      flags.push(flag('gps_impossible_accuracy', 'high', subject,
        `Claimed accuracy ${p.accuracyM} m is below any real GNSS fix`, p.atMs));
    }
    if (i === 0) continue;

    const prev = pings[i - 1];
    const dtS = (p.atMs - prev.atMs) / 1000;
    if (dtS <= 0) {
      flags.push(flag('gps_time_travel', 'high', subject,
        'A fix arrived with a timestamp at or before the previous one', p.atMs));
      continue;
    }
    const distM = haversineM(prev.location, p.location);
    const speedKmh = (distM / dtS) * 3.6;
    if (speedKmh > rules.maxSpeedKmh) {
      flags.push(flag('gps_teleport', 'critical', subject,
        `Moved ${Math.round(distM)} m in ${Math.round(dtS)} s (${Math.round(speedKmh)} km/h)`, p.atMs));
    }
    if (distM === 0) {
      frozen += 1;
      if (frozen === rules.frozenFixes) {
        flags.push(flag('gps_frozen', 'medium', subject,
          `Location identical across ${rules.frozenFixes} fixes while on a ride`, p.atMs));
      }
    } else {
      frozen = 0;
    }
  }
  return flags;
}

// ── 2 · Collusion ──────────────────────────────────────────────────
export interface RideFact {
  rideId: string;
  riderId: string;
  driverId: string;
  distanceM: number;
  durationS: number;
  fare: number;
  bonusPaid: number;
  completedAtMs: number;
  cancelledAfterArrival?: boolean;
}

export interface CollusionRules {
  /** Same pair this many times in the window is suspicious. */
  pairRepeatThreshold: number;
  windowMs: number;
  /** A "ride" shorter than this is not a real trip. */
  minRealDistanceM: number;
  minRealDurationS: number;
  /** Cancel-after-arrival count that suggests no-show-fee farming. */
  arrivalCancelThreshold: number;
}

export const DEFAULT_COLLUSION_RULES: CollusionRules = {
  pairRepeatThreshold: 4,
  windowMs: 7 * 24 * 60 * 60 * 1000,
  minRealDistanceM: 400,
  minRealDurationS: 120,
  arrivalCancelThreshold: 3,
};

/** Looks for a rider and driver working the platform together. */
export function detectCollusion(
  rides: RideFact[],
  nowMs: number,
  rules: CollusionRules = DEFAULT_COLLUSION_RULES,
): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const recent = rides.filter(r => nowMs - r.completedAtMs <= rules.windowMs);
  const pairs = new Map<string, RideFact[]>();
  for (const r of recent) {
    const key = `${r.riderId}|${r.driverId}`;
    pairs.set(key, [...(pairs.get(key) ?? []), r]);
  }

  for (const [key, list] of pairs) {
    const [riderId, driverId] = key.split('|');
    const subject = `${driverId} ↔ ${riderId}`;

    if (list.length >= rules.pairRepeatThreshold) {
      flags.push(flag('collusion_repeat_pair', 'high', subject,
        `${list.length} rides between the same rider and chauffeur this week`, nowMs));
    }

    const ghosts = list.filter(r =>
      r.distanceM < rules.minRealDistanceM || r.durationS < rules.minRealDurationS);
    if (ghosts.length >= 2) {
      const bonus = round3(ghosts.reduce((s, r) => s + r.bonusPaid, 0));
      flags.push(flag('collusion_bonus_farming', 'critical', subject,
        `${ghosts.length} rides too short to be real, ${bonus} JOD of bonuses paid`, nowMs));
    }

    const arrivalCancels = list.filter(r => r.cancelledAfterArrival).length;
    if (arrivalCancels >= rules.arrivalCancelThreshold) {
      flags.push(flag('collusion_cancel_farming', 'high', subject,
        `${arrivalCancels} cancellations after arrival`, nowMs));
    }
  }
  return flags;
}

// ── 3 · Payment abuse ──────────────────────────────────────────────
export interface PaymentAttempt {
  userId: string;
  atMs: number;
  ok: boolean;
  /** Last4 or token fingerprint — never a PAN. */
  cardFingerprint: string;
}

export interface PaymentRules {
  /** Failures within the window that look like card testing. */
  failureThreshold: number;
  windowMs: number;
  /** Distinct cards tried within the window. */
  cardVelocityThreshold: number;
}

export const DEFAULT_PAYMENT_RULES: PaymentRules = {
  failureThreshold: 4,
  windowMs: 60 * 60 * 1000,
  cardVelocityThreshold: 3,
};

export function detectPaymentAbuse(
  userId: string,
  attempts: PaymentAttempt[],
  nowMs: number,
  rules: PaymentRules = DEFAULT_PAYMENT_RULES,
): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const recent = attempts.filter(a => a.userId === userId && nowMs - a.atMs <= rules.windowMs);
  const failures = recent.filter(a => !a.ok).length;
  if (failures >= rules.failureThreshold) {
    flags.push(flag('payment_card_testing', 'critical', userId,
      `${failures} declined authorizations within the hour`, nowMs));
  }
  const cards = new Set(recent.map(a => a.cardFingerprint)).size;
  if (cards >= rules.cardVelocityThreshold) {
    flags.push(flag('payment_card_velocity', 'high', userId,
      `${cards} different cards tried within the hour`, nowMs));
  }
  return flags;
}

// ── 4 · Fake accounts ──────────────────────────────────────────────
export interface SignupFact {
  userId: string;
  atMs: number;
  deviceId: string;
  ip: string;
  phone: string;
  promoUsed?: string | null;
}

export interface AccountRules {
  /** Accounts from one device before it looks like promo farming. */
  perDeviceThreshold: number;
  perIpThreshold: number;
  windowMs: number;
}

export const DEFAULT_ACCOUNT_RULES: AccountRules = {
  perDeviceThreshold: 3,
  perIpThreshold: 6,
  windowMs: 24 * 60 * 60 * 1000,
};

export function detectFakeAccounts(
  signups: SignupFact[],
  nowMs: number,
  rules: AccountRules = DEFAULT_ACCOUNT_RULES,
): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const recent = signups.filter(s => nowMs - s.atMs <= rules.windowMs);
  const byDevice = new Map<string, SignupFact[]>();
  const byIp = new Map<string, SignupFact[]>();
  for (const s of recent) {
    byDevice.set(s.deviceId, [...(byDevice.get(s.deviceId) ?? []), s]);
    byIp.set(s.ip, [...(byIp.get(s.ip) ?? []), s]);
  }
  for (const [device, list] of byDevice) {
    if (list.length >= rules.perDeviceThreshold) {
      const promos = list.filter(s => s.promoUsed).length;
      flags.push(flag('account_device_farm',
        promos >= 2 ? 'critical' : 'high', device,
        `${list.length} accounts from one device${promos ? `, ${promos} redeeming promos` : ''}`, nowMs));
    }
  }
  for (const [ip, list] of byIp) {
    if (list.length >= rules.perIpThreshold) {
      flags.push(flag('account_ip_velocity', 'medium', ip,
        `${list.length} signups from one IP in a day`, nowMs));
    }
  }
  return flags;
}

// ── the engine ─────────────────────────────────────────────────────
export interface RiskCase {
  id: string;
  subject: string;
  score: number;
  decision: RiskDecision;
  flags: RiskFlag[];
  openedAtMs: number;
  status: 'open' | 'cleared' | 'confirmed';
}

export const RISK_THRESHOLDS = { review: 30, block: 70 };

export class RiskEngine {
  private cases = new Map<string, RiskCase>();
  private seq = 0;

  /** Fold flags into a per-subject case. Never auto-punishes — opens a case. */
  ingest(flags: RiskFlag[], nowMs: number): RiskCase[] {
    const touched = new Set<string>();
    for (const f of flags) {
      let c = this.cases.get(f.subject);
      if (!c || c.status !== 'open') {
        this.seq += 1;
        c = {
          id: `risk_${this.seq}`, subject: f.subject, score: 0,
          decision: 'allow', flags: [], openedAtMs: nowMs, status: 'open',
        };
        this.cases.set(f.subject, c);
      }
      // The same code twice adds less than two different signals would.
      const seen = c.flags.filter(x => x.code === f.code).length;
      c.flags.push(f);
      c.score = Math.min(100, round3(c.score + f.score / (seen + 1)));
      c.decision = c.score >= RISK_THRESHOLDS.block ? 'block'
        : c.score >= RISK_THRESHOLDS.review ? 'review' : 'allow';
      touched.add(f.subject);
    }
    return [...touched].map(s => ({ ...(this.cases.get(s) as RiskCase) }));
  }

  caseFor(subject: string): RiskCase | null {
    const c = this.cases.get(subject);
    return c ? { ...c } : null;
  }

  openCases(): RiskCase[] {
    return [...this.cases.values()]
      .filter(c => c.status === 'open' && c.decision !== 'allow')
      .sort((a, b) => b.score - a.score)
      .map(c => ({ ...c }));
  }

  /** A human in the control room decides. */
  resolve(subject: string, verdict: 'cleared' | 'confirmed'): RiskCase | null {
    const c = this.cases.get(subject);
    if (!c) return null;
    c.status = verdict;
    return { ...c };
  }
}
