// Pricing mirror of pricing_config / fixed_prices / app_config seeds
// (0003_rides_dispatch.sql + 0004_wallets.sql). The server is the source of
// truth; this mirror powers instant client quotes and the mock backend.

import type { FareBreakdown, FareQuote, RideMode, RideTier } from './types.ts';
import { round3 } from './util.ts';

export interface TierPricing {
  baseFare: number; perKm: number; perMin: number; minFare: number;
  musicFee: number; waitingFreeMin: number; waitingPerMin: number;
}

export const SILENT_PRICING: Record<RideTier, TierPricing> = {
  standard:      { baseFare: 1.000, perKm: 0.350, perMin: 0.040, minFare: 2.500, musicFee: 0,     waitingFreeMin: 5, waitingPerMin: 0.100 },
  premium:       { baseFare: 1.400, perKm: 0.500, perMin: 0.055, minFare: 3.000, musicFee: 0,     waitingFreeMin: 5, waitingPerMin: 0.100 },
  extra_premium: { baseFare: 1.700, perKm: 0.600, perMin: 0.065, minFare: 3.500, musicFee: 1.500, waitingFreeMin: 5, waitingPerMin: 0.100 },
};

export const FIXED_PRICES: Record<'night_drive' | 'chauffeur', Record<number, number>> = {
  night_drive: { 30: 7.000, 60: 12.000, 120: 21.000 },
  chauffeur:   { 60: 6.000, 120: 10.000, 300: 22.000 },
};

export const PAYMENTS_CONFIG = {
  driverTakeRate: 0.75,
  silenceBonus: 0.600,
  instantPayoutFee: 0.500,
  currency: 'JOD' as const,
};

export const DISPATCH_CONFIG = {
  nearestDrivers: 4,
  offerTtlSeconds: 20,
  searchRadiusM: 8000,
  maxDailyPassesWithoutPenalty: 3,
};

export function quoteFare(
  mode: RideMode,
  tier: RideTier | null,
  distanceM: number | null,
  durationS: number | null,
  music: boolean,
  durationMinutes: number | null,
  openRide: boolean,
): FareQuote {
  if (mode === 'silent') {
    if (!tier) throw new Error('TIER_REQUIRED');
    const c = SILENT_PRICING[tier];
    const musicFee = music ? c.musicFee : 0;
    if (openRide || distanceM == null) {
      return {
        metered: true, base: c.baseFare, perKm: c.perKm, perMin: c.perMin,
        musicFee, waitingFreeMin: c.waitingFreeMin, waitingPerMin: c.waitingPerMin,
        currency: 'JOD',
      };
    }
    const base = c.baseFare;
    const dist = round3((c.perKm * distanceM) / 1000);
    const time = round3((c.perMin * (durationS ?? 0)) / 60);
    const total = round3(Math.max(base + dist + time, c.minFare) + musicFee);
    return {
      metered: false, base, distance: dist, time, musicFee, total,
      waitingFreeMin: c.waitingFreeMin, waitingPerMin: c.waitingPerMin, currency: 'JOD',
    };
  }
  const table = FIXED_PRICES[mode];
  const price = durationMinutes != null ? table[durationMinutes] : undefined;
  if (price == null) throw new Error('NO_FIXED_PRICE_FOR_DURATION');
  return {
    metered: false, fixed: true, total: price,
    waitingFreeMin: 5, waitingPerMin: 0.100, currency: 'JOD',
  };
}

/** Final fare at ride completion — mirrors complete_ride() in SQL. */
export function computeFinalFare(args: {
  mode: RideMode; tier: RideTier | null;
  distanceM: number; durationS: number; waitingS: number;
  hasPlaylist: boolean; durationMinutes: number | null;
}): FareBreakdown {
  if (args.mode === 'silent') {
    if (!args.tier) throw new Error('TIER_REQUIRED');
    const c = SILENT_PRICING[args.tier];
    const base = c.baseFare;
    const distance = round3((c.perKm * args.distanceM) / 1000);
    const time = round3((c.perMin * args.durationS) / 60);
    const waiting = round3(c.waitingPerMin * Math.max(args.waitingS / 60 - c.waitingFreeMin, 0));
    const music = args.hasPlaylist ? c.musicFee : 0;
    const total = round3(Math.max(base + distance + time, c.minFare) + waiting + music);
    return { base, distance, time, waiting, music, total, currency: 'JOD' };
  }
  const table = FIXED_PRICES[args.mode];
  const price = args.durationMinutes != null ? table[args.durationMinutes] : undefined;
  if (price == null) throw new Error('NO_FIXED_PRICE_FOR_DURATION');
  return { base: price, distance: 0, time: 0, waiting: 0, music: 0, total: price, currency: 'JOD' };
}
