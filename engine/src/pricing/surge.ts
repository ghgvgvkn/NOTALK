// SURGE PRICING — supply vs demand, per map cell.
//
// Uber's model: when open requests outnumber available drivers in a cell, the
// price multiplier rises; it pulls drivers toward the shortage and rations
// scarce cars. Ours adds two consumer-trust rules the founder cares about:
//   · a HARD CAP (never gouge — luxury brands don't 3x you at midnight), and
//   · disclosure BEFORE booking, in plain words, never a hidden line item.
//
// Multipliers snap to human steps (1.0 / 1.2 / 1.5 / 1.8 / 2.0) because riders
// trust round numbers more than 1.37x, and smoothing prevents price flapping.

import type { LatLng } from '../domain/types.ts';
import { GridIndex, type SpatialIndex } from '../dispatch/spatial.ts';
import { round3 } from '../domain/util.ts';

export interface SurgeConfig {
  enabled: boolean;
  /** Ratio (demand/supply) at which surge starts. 1.5 = 3 requests per 2 cars. */
  triggerRatio: number;
  /** Never exceed this multiplier, whatever the demand. */
  maxMultiplier: number;
  /** Steps riders actually see. */
  steps: number[];
  /** Weight of the previous multiplier when updating (0..1) — kills flapping. */
  smoothing: number;
  /** Surge never applies to these modes (fixed-price products). */
  exemptModes: string[];
  /** Minimum open requests in a cell before surge can trigger at all. */
  minDemand: number;
}

export const DEFAULT_SURGE_CONFIG: SurgeConfig = {
  enabled: true,
  triggerRatio: 1.5,
  maxMultiplier: 2.0,
  steps: [1.0, 1.2, 1.5, 1.8, 2.0],
  smoothing: 0.5,
  exemptModes: ['night_drive', 'chauffeur'],
  minDemand: 3,
};

export interface CellSurge {
  cell: string;
  demand: number;
  supply: number;
  ratio: number;
  multiplier: number;
}

function snap(value: number, steps: number[]): number {
  let best = steps[0];
  let bestDist = Infinity;
  for (const s of steps) {
    const d = Math.abs(s - value);
    if (d < bestDist) { bestDist = d; best = s; }
  }
  return best;
}

export class SurgeEngine {
  private readonly cfg: SurgeConfig;
  private readonly idx: SpatialIndex;
  private current = new Map<string, CellSurge>();
  /** Manual override set by ops — wins over the computed value. */
  private overrides = new Map<string, number>();

  constructor(cfg: SurgeConfig = DEFAULT_SURGE_CONFIG, idx: SpatialIndex = new GridIndex()) {
    this.cfg = { ...cfg };
    this.idx = idx;
  }

  /** Recompute every cell from live open requests and available drivers. */
  recompute(openRequests: LatLng[], availableDrivers: LatLng[]): CellSurge[] {
    const demand = new Map<string, number>();
    const supply = new Map<string, number>();
    for (const p of openRequests) {
      const c = this.idx.cellOf(p);
      demand.set(c, (demand.get(c) ?? 0) + 1);
    }
    for (const p of availableDrivers) {
      const c = this.idx.cellOf(p);
      supply.set(c, (supply.get(c) ?? 0) + 1);
    }
    const next = new Map<string, CellSurge>();
    for (const [cell, d] of demand) {
      const s = supply.get(cell) ?? 0;
      const ratio = s === 0 ? (d >= this.cfg.minDemand ? Infinity : 0) : d / s;
      let target = 1.0;
      if (this.cfg.enabled && d >= this.cfg.minDemand && ratio >= this.cfg.triggerRatio) {
        const raw = ratio === Infinity
          ? this.cfg.maxMultiplier
          : 1 + (ratio - this.cfg.triggerRatio) * 0.5 + 0.2;
        target = Math.min(this.cfg.maxMultiplier, raw);
      }
      const prev = this.current.get(cell)?.multiplier ?? 1.0;
      const smoothed = prev * this.cfg.smoothing + target * (1 - this.cfg.smoothing);
      const multiplier = Math.min(this.cfg.maxMultiplier, snap(smoothed, this.cfg.steps));
      next.set(cell, {
        cell, demand: d, supply: s,
        ratio: ratio === Infinity ? 999 : round3(ratio),
        multiplier,
      });
    }
    this.current = next;
    return [...next.values()].sort((a, b) => b.multiplier - a.multiplier);
  }

  /** What a rider standing here pays right now. Always >= 1. */
  multiplierAt(p: LatLng, mode: string): number {
    if (!this.cfg.enabled) return 1;
    if (this.cfg.exemptModes.includes(mode)) return 1;
    const cell = this.idx.cellOf(p);
    const override = this.overrides.get(cell);
    if (override != null) return Math.min(this.cfg.maxMultiplier, override);
    return this.current.get(cell)?.multiplier ?? 1;
  }

  /** Plain-language disclosure shown BEFORE booking. */
  disclosure(multiplier: number, lang: 'en' | 'ar' = 'en'): string | null {
    if (multiplier <= 1) return null;
    return lang === 'ar'
      ? `الطلب مرتفع الآن — الأسعار أعلى بـ ${multiplier}× حتى يتوفر سائقون`
      : `High demand right now — fares are ${multiplier}× until more chauffeurs are free`;
  }

  /** Ops control: pin a cell's multiplier (events, incidents). */
  setOverride(cell: string, multiplier: number | null): void {
    if (multiplier == null) this.overrides.delete(cell);
    else this.overrides.set(cell, multiplier);
  }

  snapshot(): CellSurge[] {
    return [...this.current.values()].sort((a, b) => b.multiplier - a.multiplier);
  }

  get config(): SurgeConfig { return { ...this.cfg }; }
  updateConfig(patch: Partial<SurgeConfig>): SurgeConfig {
    Object.assign(this.cfg, patch);
    return this.config;
  }
}

/** Apply surge to a fare total, keeping the rider-visible breakdown honest. */
export function applySurge(total: number, multiplier: number): {
  base: number; surgeAmount: number; total: number; multiplier: number;
} {
  const surged = round3(total * multiplier);
  return {
    base: round3(total),
    surgeAmount: round3(surged - total),
    total: surged,
    multiplier,
  };
}
