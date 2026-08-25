// VENUE QUEUES — airports and hotels don't work like street dispatch.
//
// At QAIA the rule is FIFO: the chauffeur who has waited longest gets the next
// arriving passenger, no matter who is physically closest. Break that and the
// airport authority throws you out. Same pattern serves hotel and mall ranks.
//
// Rules enforced here: you must be inside the geofence to join; you keep your
// place while you stay inside; leaving the fence drops you; declining a call
// sends you to the back; and a stale position (phone asleep) expires.

import type { LatLng } from '../domain/types.ts';
import { haversineM } from '../domain/util.ts';

export interface Venue {
  id: string;
  name: string;
  center: LatLng;
  radiusM: number;
  /** Positions older than this are dropped — the driver went home. */
  staleAfterMs: number;
}

export const QAIA: Venue = {
  id: 'qaia',
  name: 'Queen Alia International Airport',
  center: { lat: 31.7226, lng: 35.9932 },
  radiusM: 1200,
  staleAfterMs: 15 * 60 * 1000,
};

export interface QueueEntry {
  driverId: string;
  joinedAtMs: number;
  lastSeenMs: number;
  position: number;
}

export class VenueQueue {
  readonly venue: Venue;
  private entries: QueueEntry[] = [];
  private readonly nowMs: () => number;

  constructor(venue: Venue, opts?: { nowMs?: () => number }) {
    this.venue = venue;
    this.nowMs = opts?.nowMs ?? (() => Date.now());
  }

  private inside(p: LatLng): boolean {
    return haversineM(p, this.venue.center) <= this.venue.radiusM;
  }

  private renumber(): void {
    this.entries.forEach((e, i) => { e.position = i + 1; });
  }

  /** Join the back of the rank. Refused outside the geofence. */
  join(driverId: string, at: LatLng): { ok: boolean; position?: number; reason?: string } {
    if (!this.inside(at)) {
      return { ok: false, reason: 'OUTSIDE_VENUE' };
    }
    const existing = this.entries.find(e => e.driverId === driverId);
    if (existing) {
      existing.lastSeenMs = this.nowMs();
      return { ok: true, position: existing.position };
    }
    this.entries.push({
      driverId, joinedAtMs: this.nowMs(), lastSeenMs: this.nowMs(), position: 0,
    });
    this.renumber();
    return { ok: true, position: this.entries.length };
  }

  /** Heartbeat. Drivers who drift outside the fence lose their place. */
  heartbeat(driverId: string, at: LatLng): boolean {
    const e = this.entries.find(x => x.driverId === driverId);
    if (!e) return false;
    if (!this.inside(at)) { this.leave(driverId); return false; }
    e.lastSeenMs = this.nowMs();
    return true;
  }

  leave(driverId: string): void {
    this.entries = this.entries.filter(e => e.driverId !== driverId);
    this.renumber();
  }

  /** Drop anyone whose phone stopped reporting. */
  sweep(): string[] {
    const cutoff = this.nowMs() - this.venue.staleAfterMs;
    const dropped = this.entries.filter(e => e.lastSeenMs < cutoff).map(e => e.driverId);
    if (dropped.length) {
      this.entries = this.entries.filter(e => e.lastSeenMs >= cutoff);
      this.renumber();
    }
    return dropped;
  }

  /** FIFO: the longest waiting driver, regardless of distance. */
  peek(): QueueEntry | null {
    this.sweep();
    return this.entries.length ? { ...this.entries[0] } : null;
  }

  /** Assign the next passenger. The driver leaves the rank. */
  callNext(): QueueEntry | null {
    const next = this.peek();
    if (!next) return null;
    this.leave(next.driverId);
    return next;
  }

  /** Declined the fare — back of the line, place lost. */
  sendToBack(driverId: string): number | null {
    const e = this.entries.find(x => x.driverId === driverId);
    if (!e) return null;
    this.entries = this.entries.filter(x => x.driverId !== driverId);
    e.joinedAtMs = this.nowMs();
    this.entries.push(e);
    this.renumber();
    return e.position;
  }

  positionOf(driverId: string): number | null {
    return this.entries.find(e => e.driverId === driverId)?.position ?? null;
  }

  get depth(): number { return this.entries.length; }

  /** What the driver app shows: place in line and a rough wait. */
  status(driverId: string, avgServiceMinutes = 4): { position: number; ahead: number; etaMinutes: number } | null {
    const pos = this.positionOf(driverId);
    if (pos == null) return null;
    return { position: pos, ahead: pos - 1, etaMinutes: Math.max(0, (pos - 1) * avgServiceMinutes) };
  }

  snapshot(): QueueEntry[] { return this.entries.map(e => ({ ...e })); }
}
