// Route calculation — "the calculation mode".
//
// Drop in a Google Maps API key and the engine computes real road distance +
// traffic-aware duration via the Routes API, then prices the ride with YOUR
// per-km / per-minute rates (pricing.ts — all numbers are data, not code).
// No key (or Google down)? The haversine estimator keeps quoting: straight-line
// distance × a city detour factor at city speed. The app never shows "no price".

import type { FareQuote, LatLng, RideMode, RideTier } from './types.ts';
import { quoteFare } from './pricing.ts';
import { haversineM } from './util.ts';

export interface RouteResult {
  distanceM: number;
  durationS: number;
  source: 'google' | 'estimate';
}

export interface RouteProvider {
  computeRoute(from: LatLng, to: LatLng, stops?: LatLng[]): Promise<RouteResult>;
}

/** Amman city driving heuristics for the no-key fallback. */
export const ESTIMATOR_DEFAULTS = {
  detourFactor: 1.35,   // roads are never straight lines
  avgSpeedKmh: 28,      // city traffic average
};

export class HaversineRouteEstimator implements RouteProvider {
  private readonly detour: number;
  private readonly speedKmh: number;

  constructor(opts?: { detourFactor?: number; avgSpeedKmh?: number }) {
    this.detour = opts?.detourFactor ?? ESTIMATOR_DEFAULTS.detourFactor;
    this.speedKmh = opts?.avgSpeedKmh ?? ESTIMATOR_DEFAULTS.avgSpeedKmh;
  }

  async computeRoute(from: LatLng, to: LatLng, stops: LatLng[] = []): Promise<RouteResult> {
    const points = [from, ...stops, to];
    let straightM = 0;
    for (let i = 0; i < points.length - 1; i++) {
      straightM += haversineM(points[i], points[i + 1]);
    }
    const distanceM = Math.round(straightM * this.detour);
    const durationS = Math.round((distanceM / 1000 / this.speedKmh) * 3600);
    return { distanceM, durationS, source: 'estimate' };
  }
}

type FetchLike = (url: string, init: {
  method: string; headers: Record<string, string>; body: string;
}) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Google Routes API v2 (traffic-aware). Bring your own API key. */
export class GoogleRoutesProvider implements RouteProvider {
  private readonly apiKey: string;
  private readonly fetchFn: FetchLike;

  constructor(apiKey: string, fetchFn?: FetchLike) {
    this.apiKey = apiKey;
    this.fetchFn = fetchFn ?? (globalThis.fetch as unknown as FetchLike);
  }

  async computeRoute(from: LatLng, to: LatLng, stops: LatLng[] = []): Promise<RouteResult> {
    const loc = (p: LatLng) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
    const res = await this.fetchFn('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': this.apiKey,
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration',
      },
      body: JSON.stringify({
        origin: loc(from),
        destination: loc(to),
        intermediates: stops.map(loc),
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
      }),
    });
    if (!res.ok) throw new Error(`ROUTE_PROVIDER_FAILED: HTTP ${res.status}`);
    const data = await res.json() as { routes?: Array<{ distanceMeters?: number; duration?: string }> };
    const route = data.routes?.[0];
    if (!route || route.distanceMeters == null || !route.duration) {
      throw new Error('ROUTE_PROVIDER_FAILED: empty response');
    }
    return {
      distanceM: route.distanceMeters,
      durationS: Math.round(parseFloat(route.duration.replace(/s$/i, ''))),
      source: 'google',
    };
  }
}

/**
 * The calculation mode: Google when a key is present, estimator otherwise —
 * and the estimator also catches any Google failure so quoting never breaks.
 */
export class RouteCalculator {
  private readonly primary: RouteProvider | null;
  private readonly fallback: HaversineRouteEstimator;

  constructor(opts?: { googleApiKey?: string | null; fetchFn?: FetchLike; estimator?: { detourFactor?: number; avgSpeedKmh?: number } }) {
    this.primary = opts?.googleApiKey
      ? new GoogleRoutesProvider(opts.googleApiKey, opts.fetchFn)
      : null;
    this.fallback = new HaversineRouteEstimator(opts?.estimator);
  }

  async computeRoute(from: LatLng, to: LatLng, stops: LatLng[] = []): Promise<RouteResult> {
    if (this.primary) {
      try {
        return await this.primary.computeRoute(from, to, stops);
      } catch {
        // Google unreachable / quota / bad key → estimate rather than fail the quote
      }
    }
    return this.fallback.computeRoute(from, to, stops);
  }

  /** Route + YOUR rates → the price. One call from pickup/drop-off to a quote. */
  async fareForRoute(args: {
    mode: RideMode; tier: RideTier | null;
    from: LatLng; to: LatLng; stops?: LatLng[];
    music?: boolean; durationMinutes?: number | null; openRide?: boolean;
  }): Promise<{ route: RouteResult; quote: FareQuote }> {
    const route = await this.computeRoute(args.from, args.to, args.stops ?? []);
    const quote = quoteFare(
      args.mode, args.tier, route.distanceM, route.durationS,
      !!args.music, args.durationMinutes ?? null, !!args.openRide,
    );
    return { route, quote };
  }
}

/** Driver-side helper: how far to the customer and how long to reach them. */
export function pickupEta(driver: LatLng, pickup: LatLng, avgSpeedKmh = ESTIMATOR_DEFAULTS.avgSpeedKmh): {
  distanceKm: number; etaMinutes: number;
} {
  const distM = haversineM(driver, pickup) * ESTIMATOR_DEFAULTS.detourFactor;
  return {
    distanceKm: Math.round(distM / 10) / 100,
    etaMinutes: Math.max(1, Math.ceil((distM / 1000 / avgSpeedKmh) * 60)),
  };
}
