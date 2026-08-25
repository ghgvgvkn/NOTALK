// EventReporter — batches monitor events to the backend (ingest_audio_event),
// survives offline gaps, and never blocks the audio pipeline.

import type { MonitorEvent } from './pipeline.ts';
import type { RidePhase } from '../domain/types.ts';

export interface OutboundEvent extends MonitorEvent {
  rideId: string;
  sessionId: string | null;
  phase: RidePhase;
  device: 'driver' | 'rider';
}

export type EventSender = (batch: OutboundEvent[]) => Promise<void>;

export class EventReporter {
  private queue: OutboundEvent[] = [];
  private readonly maxQueue: number;
  private flushing = false;
  failures = 0;

  constructor(maxQueue = 500) {
    this.maxQueue = maxQueue;
  }

  add(evt: OutboundEvent): void {
    this.queue.push(evt);
    if (this.queue.length > this.maxQueue) {
      // drop oldest informational events first; never drop decisions
      const keep = this.queue.filter(
        e => e.verdict === 'driver_warned'
          || e.verdict === 'pending_rider_confirmation'
          || e.verdict === 'auto_confirmed',
      );
      const informational = this.queue.filter(e => !keep.includes(e));
      this.queue = [...keep, ...informational.slice(-Math.max(0, this.maxQueue - keep.length))];
    }
  }

  get pending(): number { return this.queue.length; }

  /** Send everything queued. On failure the batch stays queued for the next flush. */
  async flush(send: EventSender): Promise<boolean> {
    if (this.flushing || this.queue.length === 0) return true;
    this.flushing = true;
    const batch = this.queue;
    this.queue = [];
    try {
      await send(batch);
      this.failures = 0;
      return true;
    } catch {
      this.failures += 1;
      this.queue = [...batch, ...this.queue];
      return false;
    } finally {
      this.flushing = false;
    }
  }
}
