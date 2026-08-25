// ANALYTICS — the numbers that tell you whether this is a business.
//
// Three views, deliberately small and honest:
//   FUNNEL — where riders fall out between opening the app and finishing a ride.
//   COHORTS — do the people who tried it come back? (the only real product signal)
//   UNIT ECONOMICS — what one ride actually earns after the chauffeur, the
//     silence bonus and the payment fee. If this number is negative, scale kills you.

import { round3 } from '../domain/util.ts';

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;

// ── funnel ─────────────────────────────────────────────────────────
export interface FunnelInput {
  appOpens: number;
  quotesViewed: number;
  ridesRequested: number;
  ridesOffered: number;
  ridesAccepted: number;
  ridesCompleted: number;
}

export interface FunnelStage {
  stage: string;
  count: number;
  /** Share of the previous stage that made it here. */
  conversion: number;
  /** How many were lost at this step. */
  dropOff: number;
}

export function buildFunnel(i: FunnelInput): FunnelStage[] {
  const steps: Array<[string, number]> = [
    ['App opened', i.appOpens],
    ['Price viewed', i.quotesViewed],
    ['Ride requested', i.ridesRequested],
    ['Chauffeur offered', i.ridesOffered],
    ['Offer accepted', i.ridesAccepted],
    ['Ride completed', i.ridesCompleted],
  ];
  return steps.map(([stage, count], idx) => {
    const prev = idx === 0 ? count : steps[idx - 1][1];
    return {
      stage, count,
      conversion: prev === 0 ? 0 : round3(count / prev),
      dropOff: Math.max(0, prev - count),
    };
  });
}

/** The stage bleeding the most riders — where to spend next week. */
export function worstDropOff(stages: FunnelStage[]): FunnelStage | null {
  const candidates = stages.slice(1);
  if (candidates.length === 0) return null;
  return candidates.reduce((a, b) => (b.dropOff > a.dropOff ? b : a));
}

// ── cohorts ────────────────────────────────────────────────────────
export interface RiderEvent { riderId: string; atMs: number }

export interface CohortRow {
  cohortStartMs: number;
  size: number;
  /** retention[n] = share of the cohort still riding n weeks later. */
  retention: number[];
}

export function buildCohorts(events: RiderEvent[], nowMs: number, weeks = 4): CohortRow[] {
  if (events.length === 0) return [];
  const firstRide = new Map<string, number>();
  for (const e of events) {
    const prev = firstRide.get(e.riderId);
    if (prev == null || e.atMs < prev) firstRide.set(e.riderId, e.atMs);
  }
  const weekOf = (ms: number) => Math.floor(ms / WEEK) * WEEK;
  const cohorts = new Map<number, Set<string>>();
  for (const [riderId, ms] of firstRide) {
    const w = weekOf(ms);
    cohorts.set(w, (cohorts.get(w) ?? new Set()).add(riderId));
  }
  const byRider = new Map<string, number[]>();
  for (const e of events) {
    byRider.set(e.riderId, [...(byRider.get(e.riderId) ?? []), e.atMs]);
  }
  return [...cohorts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([cohortStartMs, members]) => {
      const retention: number[] = [];
      for (let w = 0; w < weeks; w++) {
        const from = cohortStartMs + w * WEEK;
        const to = from + WEEK;
        if (from > nowMs) { retention.push(0); continue; }
        const active = [...members].filter(r =>
          (byRider.get(r) ?? []).some(ms => ms >= from && ms < to)).length;
        retention.push(round3(active / members.size));
      }
      return { cohortStartMs, size: members.size, retention };
    });
}

// ── unit economics ─────────────────────────────────────────────────
export interface UnitEconInput {
  grossFare: number;
  takeRate: number;
  silenceBonusPaid: number;
  /** Card/PSP fee as a share of the fare. */
  paymentFeeRate: number;
  /** Anything you spend to serve one ride (support, SMS, maps calls). */
  variableCostPerRide: number;
  promoDiscount?: number;
}

export interface UnitEconomics {
  grossFare: number;
  promoDiscount: number;
  netFare: number;
  driverPayout: number;
  platformRevenue: number;
  silenceBonus: number;
  paymentFee: number;
  variableCost: number;
  contributionMargin: number;
  marginPct: number;
  /** True when the ride loses money — the number that kills startups quietly. */
  underwater: boolean;
}

export function unitEconomics(i: UnitEconInput): UnitEconomics {
  const promoDiscount = round3(i.promoDiscount ?? 0);
  const netFare = round3(i.grossFare - promoDiscount);
  const driverPayout = round3(netFare * (1 - i.takeRate));
  const platformRevenue = round3(netFare - driverPayout);
  const paymentFee = round3(netFare * i.paymentFeeRate);
  const contributionMargin = round3(
    platformRevenue - i.silenceBonusPaid - paymentFee - i.variableCostPerRide);
  return {
    grossFare: round3(i.grossFare),
    promoDiscount,
    netFare,
    driverPayout,
    platformRevenue,
    silenceBonus: round3(i.silenceBonusPaid),
    paymentFee,
    variableCost: round3(i.variableCostPerRide),
    contributionMargin,
    marginPct: netFare === 0 ? 0 : round3(contributionMargin / netFare),
    underwater: contributionMargin < 0,
  };
}

// ── rollup ─────────────────────────────────────────────────────────
export interface DailyPoint { dayMs: number; rides: number; revenue: number; silentPct: number }

export function dailySeries(
  rides: Array<{ completedAtMs: number | null; fare: number; clean: boolean }>,
  days: number,
  nowMs: number,
): DailyPoint[] {
  const out: DailyPoint[] = [];
  const startOfDay = (ms: number) => Math.floor(ms / DAY) * DAY;
  for (let d = days - 1; d >= 0; d--) {
    const dayMs = startOfDay(nowMs) - d * DAY;
    const inDay = rides.filter(r =>
      r.completedAtMs != null && r.completedAtMs >= dayMs && r.completedAtMs < dayMs + DAY);
    out.push({
      dayMs,
      rides: inDay.length,
      revenue: round3(inDay.reduce((s, r) => s + r.fare, 0)),
      silentPct: inDay.length === 0 ? 100
        : Math.round((inDay.filter(r => r.clean).length / inDay.length) * 100),
    });
  }
  return out;
}
