// Tests for the calculation mode (Google Routes + fallback estimator),
// driver pickup ETA, what-to-wear advice, and the ops dashboard.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockBackend } from '../src/api/mock.ts';
import { quoteFare } from '../src/domain/pricing.ts';
import {
  ESTIMATOR_DEFAULTS, GoogleRoutesProvider, HaversineRouteEstimator,
  RouteCalculator, pickupEta,
} from '../src/domain/routes.ts';
import { outfitAdvice } from '../src/domain/weather.ts';
import { haversineM } from '../src/domain/util.ts';

const ABDOUN = { lat: 31.951, lng: 35.910 };
const ABDALI = { lat: 31.962, lng: 35.905 };

// ── the calculation mode ────────────────────────────────────────────

test('estimator: straight line × detour factor at city speed', async () => {
  const est = new HaversineRouteEstimator();
  const r = await est.computeRoute(ABDOUN, ABDALI);
  const straight = haversineM(ABDOUN, ABDALI);
  assert.equal(r.source, 'estimate');
  assert.equal(r.distanceM, Math.round(straight * ESTIMATOR_DEFAULTS.detourFactor));
  assert.equal(r.durationS, Math.round((r.distanceM / 1000 / ESTIMATOR_DEFAULTS.avgSpeedKmh) * 3600));
  // stops extend the route
  const withStop = await est.computeRoute(ABDOUN, ABDALI, [{ lat: 31.97, lng: 35.92 }]);
  assert.ok(withStop.distanceM > r.distanceM);
});

test('google provider: calls the Routes API with the key, parses the answer', async () => {
  let captured: { url?: string; key?: string; body?: any } = {};
  const fakeFetch = async (url: string, init: any) => {
    captured = { url, key: init.headers['X-Goog-Api-Key'], body: JSON.parse(init.body) };
    return {
      ok: true, status: 200,
      json: async () => ({ routes: [{ distanceMeters: 7200, duration: '1080s' }] }),
    };
  };
  const g = new GoogleRoutesProvider('MY_KEY', fakeFetch as any);
  const r = await g.computeRoute(ABDOUN, ABDALI);
  assert.equal(r.source, 'google');
  assert.equal(r.distanceM, 7200);
  assert.equal(r.durationS, 1080);
  assert.equal(captured.key, 'MY_KEY');
  assert.ok(captured.url?.includes('routes.googleapis.com'));
  assert.equal(captured.body.routingPreference, 'TRAFFIC_AWARE');
});

test('calculator: uses Google when keyed, falls back when it fails or no key', async () => {
  const failingFetch = async () => ({ ok: false, status: 403, json: async () => ({}) });
  const keyedButBroken = new RouteCalculator({ googleApiKey: 'BAD', fetchFn: failingFetch as any });
  assert.equal((await keyedButBroken.computeRoute(ABDOUN, ABDALI)).source, 'estimate');
  const noKey = new RouteCalculator({});
  assert.equal((await noKey.computeRoute(ABDOUN, ABDALI)).source, 'estimate');
});

test('fareForRoute: route + your per-km rates = the price', async () => {
  const calc = new RouteCalculator({});
  const { route, quote } = await calc.fareForRoute({
    mode: 'silent', tier: 'premium', from: ABDOUN, to: ABDALI, music: false,
  });
  const expected = quoteFare('silent', 'premium', route.distanceM, route.durationS, false, null, false);
  assert.equal(quote.total, expected.total);
  assert.ok((quote.total as number) > 0);
});

test('pickupEta: the driver sees distance and minutes to the customer', () => {
  const eta = pickupEta({ lat: 31.9515, lng: 35.9105 }, ABDOUN);
  assert.ok(eta.distanceKm > 0 && eta.distanceKm < 1);
  assert.ok(eta.etaMinutes >= 1 && eta.etaMinutes <= 5);
});

// ── what to wear ────────────────────────────────────────────────────

test('outfit advice: the founder bands, in plain words', () => {
  assert.equal(outfitAdvice(34).icon, 'tshirt');
  assert.match(outfitAdvice(34).headline, /Very hot today — 34°/);
  assert.match(outfitAdvice(27).advice, /T-shirt is all you need/);
  const warm = outfitAdvice(18);
  assert.equal(warm.icon, 'shirt');
  assert.match(warm.headline, /Warm today — 18°/);
  assert.match(warm.advice, /don't carry anything heavy/);
  assert.equal(outfitAdvice(12).icon, 'light_jacket');
  assert.match(outfitAdvice(12).advice, /light jacket so you don't feel cold/);
  assert.equal(outfitAdvice(5).icon, 'jacket');
  assert.equal(outfitAdvice(-2).icon, 'coat');
  const rainy = outfitAdvice(14, 'rain');
  assert.equal(rainy.umbrella, true);
  assert.match(rainy.advice, /umbrella/);
});

// ── the dashboard + ride IDs ────────────────────────────────────────

test('every ride gets one shared ID; the dashboard counts everything', async () => {
  let t = 0;
  const b = new MockBackend({ nowMs: () => t });
  const rider = await b.signUp({ fullName: 'Ahmed' });
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  const omar = await b.signUp({ fullName: 'Omar' });
  const app = await b.submitDriverApplication(omar.id, {
    fullName: 'Omar', carMake: 'Lexus', carModel: 'ES', carYear: 2023,
    plate: '22-9', services: ['silent'],
  });
  await b.approveDriverApplication(app);
  await b.setDriverPresence(omar.id, true, { lat: 31.9515, lng: 35.9105 });

  t = 1000;
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: ABDOUN, pickupLabel: 'Abdoun Circle',
    dropoff: ABDALI, dropoffLabel: 'Abdali',
  });
  assert.match(ride.code, /^NT-\d+$/);                 // the shared ride ID
  assert.equal(offers[0].pickupLabel, 'Abdoun Circle'); // where to meet the customer
  assert.ok(offers[0].etaMinutes >= 1);                 // how long to reach them
  assert.ok(offers[0].distanceKm > 0);                  // how far they are

  await b.acceptOffer(omar.id, offers[0].id);
  await b.startRide(omar.id, ride.id);
  t += 900_000;
  const fare = await b.completeRide(omar.id, ride.id, { distanceM: 7200, durationS: 1080, waitingS: 0 });

  const dash = await b.dashboard();
  assert.equal(dash.totalRides, 1);
  assert.equal(dash.completedRides, 1);
  assert.equal(dash.activeNow, 0);
  assert.equal(dash.onlineDrivers, 1);
  assert.equal(dash.perfectlySilentPct, 100);
  assert.equal(dash.revenueTotal, fare.total);
  assert.equal(dash.recentRides[0].code, ride.code);
  assert.equal(dash.recentRides[0].route, 'Abdoun Circle → Abdali');
  assert.equal(dash.recentRides[0].riderName, 'Ahmed');
  assert.equal(dash.recentRides[0].driverName, 'Omar');
});
