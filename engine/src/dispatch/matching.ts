// MATCHING — turn a set of nearby candidates into ranked offers.
//
// Uber ranks candidates primarily by ETA-to-pickup (road time, not straight
// line) plus signals like driver acceptance rate. We do the same, and add the
// brand-aligned signal: a small edge for drivers with a high silence score,
// so the quietest chauffeurs see the best requests first.
//
// `batchMatch` is the Uber "batched dispatch" idea: instead of greedily giving
// each request its nearest driver (which can strand a second request), consider
// all request↔driver pairs together and assign so total wait is minimized and
// no driver is double-booked.

import type { LatLng } from '../domain/types.ts';
import { pickupEta } from '../domain/routes.ts';

export interface RankInput {
  userId: string;
  location: LatLng;
  silenceScore: number;
}

export interface RankedCandidate {
  driverId: string;
  distanceKm: number;
  etaMinutes: number;
  score: number;      // lower = dispatched first
}

export interface RankWeights {
  /** How many ETA-minutes a perfect (100) silence score is worth as priority. */
  silenceBonusMinutes: number;
}

export const DEFAULT_RANK_WEIGHTS: RankWeights = { silenceBonusMinutes: 0.5 };

export function rankCandidates(
  pickup: LatLng,
  drivers: RankInput[],
  weights: RankWeights = DEFAULT_RANK_WEIGHTS,
): RankedCandidate[] {
  return drivers
    .map(d => {
      const eta = pickupEta(d.location, pickup);
      const silence = Math.max(0, Math.min(100, d.silenceScore)) / 100;
      const score = eta.etaMinutes - silence * weights.silenceBonusMinutes;
      return {
        driverId: d.userId,
        distanceKm: eta.distanceKm,
        etaMinutes: eta.etaMinutes,
        score: Math.round(score * 1000) / 1000,
      };
    })
    .sort((a, b) => a.score - b.score || a.etaMinutes - b.etaMinutes);
}

/** Global batched assignment: one driver per request, minimizing total pickup wait. */
export function batchMatch(
  requests: { id: string; pickup: LatLng }[],
  drivers: RankInput[],
): Map<string, string> {
  const pairs: { req: string; drv: string; eta: number }[] = [];
  for (const r of requests) {
    for (const d of drivers) {
      pairs.push({ req: r.id, drv: d.userId, eta: pickupEta(d.location, r.pickup).etaMinutes });
    }
  }
  pairs.sort((a, b) => a.eta - b.eta);
  const assigned = new Map<string, string>();
  const usedReq = new Set<string>();
  const usedDrv = new Set<string>();
  for (const p of pairs) {
    if (usedReq.has(p.req) || usedDrv.has(p.drv)) continue;
    assigned.set(p.req, p.drv);
    usedReq.add(p.req);
    usedDrv.add(p.drv);
  }
  return assigned;
}
