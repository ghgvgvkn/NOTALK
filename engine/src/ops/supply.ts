// DRIVER SUPPLY TOOLS — how you get cars where the riders are.
//
// Two levers, the same ones every mature platform uses:
//   1. INFORMATION — a demand heatmap so a chauffeur can see where to wait.
//   2. INCENTIVES — quests ("12 silent rides this week → JD 15") that pay for
//      the behaviour you actually want: showing up at peak, and staying quiet.

import type { LatLng } from '../domain/types.ts';
import { GridIndex, type SpatialIndex } from '../dispatch/spatial.ts';
import { round3 } from '../domain/util.ts';

// ── heatmap ────────────────────────────────────────────────────────
export type HeatLevel = 'quiet' | 'busy' | 'hot';

export interface HeatCell {
  cell: string;
  center: LatLng;
  demand: number;
  supply: number;
  level: HeatLevel;
  surgeMultiplier: number;
  /** Human hint shown in the driver app. */
  hint: string;
}

export class DemandHeatmap {
  private readonly idx: SpatialIndex;
  private readonly cellM: number;
  constructor(idx: SpatialIndex = new GridIndex(), cellM = 500) {
    this.idx = idx;
    this.cellM = cellM;
  }

  build(
    openRequests: LatLng[],
    availableDrivers: LatLng[],
    surgeOf: (p: LatLng) => number = () => 1,
  ): HeatCell[] {
    const demand = new Map<string, { n: number; sample: LatLng }>();
    const supply = new Map<string, number>();
    for (const p of openRequests) {
      const c = this.idx.cellOf(p);
      const cur = demand.get(c);
      demand.set(c, { n: (cur?.n ?? 0) + 1, sample: cur?.sample ?? p });
    }
    for (const p of availableDrivers) {
      const c = this.idx.cellOf(p);
      supply.set(c, (supply.get(c) ?? 0) + 1);
    }
    const out: HeatCell[] = [];
    for (const [cell, d] of demand) {
      const s = supply.get(cell) ?? 0;
      const ratio = s === 0 ? d.n : d.n / s;
      const level: HeatLevel = ratio >= 2 ? 'hot' : ratio >= 1 ? 'busy' : 'quiet';
      const mult = surgeOf(d.sample);
      out.push({
        cell,
        center: d.sample,
        demand: d.n,
        supply: s,
        level,
        surgeMultiplier: mult,
        hint: level === 'hot'
          ? (mult > 1 ? `Very busy — fares ${mult}x here` : 'Very busy — head this way')
          : level === 'busy' ? 'Steady demand' : 'Quiet right now',
      });
    }
    return out.sort((a, b) => b.demand - a.demand);
  }

  /** Nearest hot cell a driver should drive toward, if any. */
  suggestion(driverAt: LatLng, cells: HeatCell[]): HeatCell | null {
    const hot = cells.filter(c => c.level !== 'quiet');
    if (hot.length === 0) return null;
    const dist = (a: LatLng, b: LatLng) =>
      Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 94000);
    return hot.slice().sort((x, y) =>
      (dist(driverAt, x.center) / Math.max(x.demand, 1)) -
      (dist(driverAt, y.center) / Math.max(y.demand, 1)))[0];
  }
}

// ── incentives / quests ────────────────────────────────────────────
export type QuestMetric = 'rides' | 'silent_rides' | 'peak_rides' | 'silence_streak';

export interface Quest {
  id: string;
  title: string;
  metric: QuestMetric;
  target: number;
  reward: number;
  /** Inclusive window. */
  startsAtMs: number;
  endsAtMs: number;
  active: boolean;
}

export interface QuestProgress {
  quest: Quest;
  progress: number;
  complete: boolean;
  remaining: number;
  /** What the driver sees: "3 more silent rides → JD 15". */
  label: string;
}

export interface DriverWeekStats {
  rides: number;
  silentRides: number;
  peakRides: number;
  silenceStreak: number;
}

export class IncentiveEngine {
  private quests: Quest[] = [];
  private paid = new Set<string>();      // `${driverId}:${questId}`
  private seq = 0;

  createQuest(q: Omit<Quest, 'id' | 'active'> & { active?: boolean }): Quest {
    this.seq += 1;
    const quest: Quest = { ...q, id: `qst_${this.seq}`, active: q.active ?? true };
    this.quests.push(quest);
    return { ...quest };
  }

  setActive(questId: string, active: boolean): void {
    const q = this.quests.find(x => x.id === questId);
    if (q) q.active = active;
  }

  list(): Quest[] { return this.quests.map(q => ({ ...q })); }

  activeAt(nowMs: number): Quest[] {
    return this.quests.filter(q => q.active && nowMs >= q.startsAtMs && nowMs <= q.endsAtMs);
  }

  progressFor(nowMs: number, stats: DriverWeekStats): QuestProgress[] {
    return this.activeAt(nowMs).map(quest => {
      const progress =
        quest.metric === 'rides' ? stats.rides
        : quest.metric === 'silent_rides' ? stats.silentRides
        : quest.metric === 'peak_rides' ? stats.peakRides
        : stats.silenceStreak;
      const complete = progress >= quest.target;
      const remaining = Math.max(0, quest.target - progress);
      return {
        quest, progress, complete, remaining,
        label: complete
          ? `Complete — JD ${quest.reward} earned`
          : `${remaining} more ${quest.metric.replace('_', ' ')} → JD ${quest.reward}`,
      };
    });
  }

  /** Total owed now, marking each quest paid once. */
  claim(driverId: string, nowMs: number, stats: DriverWeekStats): number {
    let total = 0;
    for (const p of this.progressFor(nowMs, stats)) {
      const key = `${driverId}:${p.quest.id}`;
      if (p.complete && !this.paid.has(key)) {
        this.paid.add(key);
        total = round3(total + p.quest.reward);
      }
    }
    return total;
  }

  hasPaid(driverId: string, questId: string): boolean {
    return this.paid.has(`${driverId}:${questId}`);
  }
}
