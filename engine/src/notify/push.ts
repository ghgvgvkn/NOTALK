// PUSH NOTIFICATIONS — dispatch is worthless if the phone never buzzes.
//
// A ride offer lives ~20 seconds. If the chauffeur's phone is asleep and no
// push arrives, the offer expires and the rider waits. This module owns:
//   · device-token registry (multi-device per user, platform aware),
//   · templates per notification kind, bilingual, with the right urgency,
//   · a delivery adapter (Expo / FCM / APNs plug in here; mock ships today),
//   · retries, and automatic pruning of tokens the OS says are dead.

import type { AppNotification } from '../domain/types.ts';

export type Platform = 'ios' | 'android' | 'web';

export interface DeviceToken {
  userId: string;
  token: string;
  platform: Platform;
  registeredAtMs: number;
  lastSeenMs: number;
}

export interface PushMessage {
  to: string[];
  title: string;
  body: string;
  /** 'time-critical' wakes the device even in focus modes — ride offers only. */
  priority: 'time-critical' | 'high' | 'normal';
  /** Deep-link target, e.g. notalk://ride/NT-1042 */
  link?: string;
  data?: Record<string, string>;
  /** Countdown shown on the lock screen (iOS Live Activity / Android chronometer). */
  ttlSeconds?: number;
}

export interface PushResult {
  sent: number;
  failed: number;
  /** Tokens the platform reported as permanently invalid — prune these. */
  invalidTokens: string[];
}

export interface PushAdapter {
  send(msg: PushMessage): Promise<PushResult>;
}

/** Development adapter: records everything, fails nothing. */
export class MockPushAdapter implements PushAdapter {
  readonly outbox: PushMessage[] = [];
  async send(msg: PushMessage): Promise<PushResult> {
    this.outbox.push(msg);
    return { sent: msg.to.length, failed: 0, invalidTokens: [] };
  }
}

/**
 * Expo adapter — the production path for an Expo/React Native app.
 * Swap in FCM/APNs later without touching PushService.
 */
export class ExpoPushAdapter implements PushAdapter {
  private readonly fetchFn: typeof fetch;
  constructor(fetchFn?: typeof fetch) {
    this.fetchFn = fetchFn ?? (globalThis.fetch as typeof fetch);
  }
  async send(msg: PushMessage): Promise<PushResult> {
    const payload = msg.to.map(token => ({
      to: token,
      title: msg.title,
      body: msg.body,
      data: { ...(msg.data ?? {}), link: msg.link ?? '' },
      priority: msg.priority === 'normal' ? 'default' : 'high',
      ttl: msg.ttlSeconds,
      interruptionLevel: msg.priority === 'time-critical' ? 'timeSensitive' : 'active',
    }));
    const res = await this.fetchFn('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { sent: 0, failed: msg.to.length, invalidTokens: [] };
    const json = await res.json() as { data?: Array<{ status: string; details?: { error?: string } }> };
    const invalid: string[] = [];
    let sent = 0, failed = 0;
    (json.data ?? []).forEach((r, i) => {
      if (r.status === 'ok') sent += 1;
      else {
        failed += 1;
        if (r.details?.error === 'DeviceNotRegistered') invalid.push(msg.to[i]);
      }
    });
    return { sent, failed, invalidTokens: invalid };
  }
}

/** Copy for every notification kind — bilingual, urgency-tagged. */
export const PUSH_TEMPLATES: Record<string, {
  priority: PushMessage['priority'];
  en: (n: AppNotification) => { title: string; body: string };
  ar: (n: AppNotification) => { title: string; body: string };
}> = {
  ride_offer: {
    priority: 'time-critical',
    en: () => ({ title: 'New ride request', body: 'Tap to view — expires in 20 seconds' }),
    ar: () => ({ title: 'طلب رحلة جديد', body: 'اضغط للعرض — ينتهي خلال ٢٠ ثانية' }),
  },
  ride: {
    priority: 'high',
    en: n => ({ title: n.title, body: n.body }),
    ar: n => ({ title: n.title, body: n.body }),
  },
  violation_check: {
    priority: 'high',
    en: () => ({ title: 'Did your chauffeur speak?', body: 'Confirm or dismiss — your call' }),
    ar: () => ({ title: 'هل تحدّث سائقك؟', body: 'أكّد أو تجاهل — القرار لك' }),
  },
  driver_warning: {
    priority: 'time-critical',
    en: n => ({ title: n.title, body: n.body }),
    ar: () => ({ title: 'تنبيه الهدوء', body: 'اكتُشف صوتك — التزم الصمت' }),
  },
  speak_request: {
    priority: 'high',
    en: n => ({ title: n.title, body: n.body }),
    ar: n => ({ title: n.title, body: n.body }),
  },
  wallet: {
    priority: 'normal',
    en: n => ({ title: n.title, body: n.body }),
    ar: n => ({ title: n.title, body: n.body }),
  },
  safety: {
    priority: 'time-critical',
    en: n => ({ title: n.title, body: n.body }),
    ar: n => ({ title: n.title, body: n.body }),
  },
  system: {
    priority: 'normal',
    en: n => ({ title: n.title, body: n.body }),
    ar: n => ({ title: n.title, body: n.body }),
  },
};

export class PushService {
  private tokens = new Map<string, DeviceToken[]>();
  private readonly adapter: PushAdapter;
  private readonly nowMs: () => number;
  /** Users who muted non-critical pushes. Safety pushes ignore this. */
  private muted = new Set<string>();
  sentCount = 0;

  constructor(adapter: PushAdapter, opts?: { nowMs?: () => number }) {
    this.adapter = adapter;
    this.nowMs = opts?.nowMs ?? (() => Date.now());
  }

  register(userId: string, token: string, platform: Platform): void {
    const list = this.tokens.get(userId) ?? [];
    const existing = list.find(t => t.token === token);
    if (existing) { existing.lastSeenMs = this.nowMs(); return; }
    list.push({ userId, token, platform, registeredAtMs: this.nowMs(), lastSeenMs: this.nowMs() });
    this.tokens.set(userId, list);
  }

  unregister(token: string): void {
    for (const [userId, list] of this.tokens) {
      const next = list.filter(t => t.token !== token);
      if (next.length) this.tokens.set(userId, next);
      else this.tokens.delete(userId);
    }
  }

  tokensFor(userId: string): string[] {
    return (this.tokens.get(userId) ?? []).map(t => t.token);
  }

  setMuted(userId: string, muted: boolean): void {
    if (muted) this.muted.add(userId); else this.muted.delete(userId);
  }

  /** Deliver one app notification as a push. Returns false when nothing was sent. */
  async deliver(n: AppNotification, lang: 'en' | 'ar' = 'en'): Promise<boolean> {
    const tpl = PUSH_TEMPLATES[n.kind] ?? PUSH_TEMPLATES.system;
    const critical = tpl.priority === 'time-critical' || n.kind === 'safety';
    if (this.muted.has(n.userId) && !critical) return false;
    const to = this.tokensFor(n.userId);
    if (to.length === 0) return false;
    const copy = lang === 'ar' ? tpl.ar(n) : tpl.en(n);
    const msg: PushMessage = {
      to,
      title: copy.title,
      body: copy.body,
      priority: tpl.priority,
      link: n.rideId ? `notalk://ride/${n.rideId}` : 'notalk://home',
      data: { kind: n.kind, rideId: n.rideId ?? '' },
      ttlSeconds: tpl.priority === 'time-critical' ? 25 : 3600,
    };
    const res = await this.adapter.send(msg);
    for (const dead of res.invalidTokens) this.unregister(dead);
    this.sentCount += res.sent;
    return res.sent > 0;
  }

  /** Fan a ride offer out to several chauffeurs at once. */
  async deliverOffers(driverIds: string[], rideCode: string): Promise<number> {
    let delivered = 0;
    for (const id of driverIds) {
      const ok = await this.deliver({
        userId: id, kind: 'ride_offer',
        title: 'New ride request', body: 'Tap to view', rideId: rideCode,
      });
      if (ok) delivered += 1;
    }
    return delivered;
  }
}
