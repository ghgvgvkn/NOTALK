// Uber-grade dispatch: geospatial index, ETA-aware ranking, batched matching.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockBackend } from '../src/api/mock.ts';
import { DriverSpatialIndex, GridIndex } from '../src/dispatch/spatial.ts';
import { batchMatch, rankCandidates } from '../src/dispatch/matching.ts';
import { haversineM } from '../src/domain/util.ts';

const ABDOUN = { lat: 31.951, lng: 35.910 };

// ── the index ───────────────────────────────────────────────────────

test('grid index: same cell for near points, different for far, rings expand', () => {
  const g = new GridIndex(500);
  assert.equal(g.cellOf(ABDOUN), g.cellOf({ lat: 31.9512, lng: 35.9102 }));
  assert.notEqual(g.cellOf(ABDOUN), g.cellOf({ lat: 31.99, lng: 35.96 }));
  assert.equal(g.shell(ABDOUN, 0).length, 1);
  assert.equal(g.shell(ABDOUN, 1).length, 8);    // the 8 neighbours
  assert.equal(g.shell(ABDOUN, 2).length, 16);   // next ring out
});

test('spatial index returns only nearby drivers — never the whole fleet', () => {
  const idx = new DriverSpatialIndex(new GridIndex(500));
  // 2,000 drivers scattered across a wide area
  for (let i = 0; i < 2000; i++) {
    idx.upsert(`far_${i}`, { lat: 31.5 + (i % 100) * 0.01, lng: 35.5 + Math.floor(i / 100) * 0.01 });
  }
  // 5 right next to the pickup
  for (let i = 0; i < 5; i++) idx.upsert(`near_${i}`, { lat: 31.9510 + i * 0.0004, lng: 35.9101 });
  assert.equal(idx.size, 2005);

  const found = idx.candidates(ABDOUN, { want: 4, radiusM: 8000 });
  assert.ok(found.length >= 4, 'found enough candidates');
  assert.ok(found.length < 60, `scanned few, not 2005 (got ${found.length})`);
  assert.ok(found.some(id => id.startsWith('near_')), 'includes the close drivers');
});

test('index tracks movement — a driver leaves the old cell', () => {
  const idx = new DriverSpatialIndex(new GridIndex(500));
  idx.upsert('d1', ABDOUN);
  assert.ok(idx.candidates(ABDOUN, { want: 1, radiusM: 1000 }).includes('d1'));
  idx.upsert('d1', { lat: 32.10, lng: 36.10 });                   // drove far away
  assert.ok(!idx.candidates(ABDOUN, { want: 1, radiusM: 1000 }).includes('d1'));
  assert.equal(idx.size, 1);                                       // moved, not duplicated
  idx.remove('d1');
  assert.equal(idx.size, 0);
});

// ── ranking ─────────────────────────────────────────────────────────

test('ranking is by ETA to pickup, not raw list order', () => {
  const ranked = rankCandidates(ABDOUN, [
    { userId: 'far',  location: { lat: 31.98, lng: 35.94 }, silenceScore: 100 },
    { userId: 'near', location: { lat: 31.9515, lng: 35.9105 }, silenceScore: 100 },
    { userId: 'mid',  location: { lat: 31.960, lng: 35.918 }, silenceScore: 100 },
  ]);
  assert.deepEqual(ranked.map(r => r.driverId), ['near', 'mid', 'far']);
  assert.ok(ranked[0].etaMinutes <= ranked[1].etaMinutes);
  assert.ok(ranked[0].distanceKm < ranked[2].distanceKm);
});

test('silence score breaks ties — the quietest chauffeur wins equal ETAs', () => {
  const spot = { lat: 31.9515, lng: 35.9105 };
  const ranked = rankCandidates(ABDOUN, [
    { userId: 'chatty', location: spot, silenceScore: 40 },
    { userId: 'quiet',  location: spot, silenceScore: 100 },
  ]);
  assert.equal(ranked[0].driverId, 'quiet');
});

// ── batched matching ────────────────────────────────────────────────

test('batch matching never double-books a driver and minimizes total wait', () => {
  const assigned = batchMatch(
    [{ id: 'rideA', pickup: ABDOUN }, { id: 'rideB', pickup: { lat: 31.985, lng: 35.945 } }],
    [
      { userId: 'd_south', location: { lat: 31.9512, lng: 35.9102 }, silenceScore: 100 },
      { userId: 'd_north', location: { lat: 31.9855, lng: 35.9455 }, silenceScore: 100 },
    ],
  );
  assert.equal(assigned.get('rideA'), 'd_south');
  assert.equal(assigned.get('rideB'), 'd_north');
  assert.equal(new Set([...assigned.values()]).size, 2);   // no driver used twice
});

// ── end to end through the backend ──────────────────────────────────

test('backend dispatch uses the index: 500 drivers, only a handful examined', async () => {
  let t = 0;
  const b = new MockBackend({ nowMs: () => t });
  const rider = await b.signUp({ fullName: 'Ahmed' });
  await b.verifyPhoneOtp(rider.id, '+962790000340');

  // one nearby chauffeur + 500 scattered across greater Amman
  const near = await b.signUp({ fullName: 'Omar' });
  const nearApp = await b.submitDriverApplication(near.id, {
    fullName: 'Omar', carMake: 'BMW', carModel: 'X5', carYear: 2024,
    plate: '22-1', services: ['silent'],
  });
  await b.approveDriverApplication(nearApp);
  await b.setDriverPresence(near.id, true, { lat: 31.9514, lng: 35.9104 });

  for (let i = 0; i < 500; i++) {
    const d = await b.signUp({ fullName: `D${i}` });
    const app = await b.submitDriverApplication(d.id, {
      fullName: `D${i}`, carMake: 'Toyota', carModel: 'RAV4', carYear: 2023,
      plate: `22-${i}`, services: ['silent'],
    });
    await b.approveDriverApplication(app);
    await b.setDriverPresence(d.id, true, {
      lat: 31.70 + (i % 25) * 0.02, lng: 35.70 + Math.floor(i / 25) * 0.02,
    });
  }

  t = 1000;
  const { offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: ABDOUN, pickupLabel: 'Abdoun Circle',
    dropoff: { lat: 31.962, lng: 35.905 }, dropoffLabel: 'Abdali',
  });

  assert.ok(offers.length >= 1);
  assert.equal(offers[0].driverId, near.id, 'nearest chauffeur offered first');
  assert.ok(offers[0].etaMinutes >= 1);
  assert.equal(offers[0].pickupLabel, 'Abdoun Circle');
  // the whole point: we did NOT look at all 501 drivers
  assert.ok(b.lastDispatchScanned < 100,
    `index kept the scan small (scanned ${b.lastDispatchScanned} of 501)`);
});

test('a driver who drives away stops receiving nearby offers', async () => {
  let t = 0;
  const b = new MockBackend({ nowMs: () => t });
  const rider = await b.signUp({ fullName: 'Ahmed' });
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  const omar = await b.signUp({ fullName: 'Omar' });
  const app = await b.submitDriverApplication(omar.id, {
    fullName: 'Omar', carMake: 'BMW', carModel: 'X5', carYear: 2024,
    plate: '22-1', services: ['silent'],
  });
  await b.approveDriverApplication(app);
  await b.setDriverPresence(omar.id, true, { lat: 31.9514, lng: 35.9104 });

  t = 1000;
  const first = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: ABDOUN, pickupLabel: 'Abdoun', openRide: true,
  });
  assert.equal(first.offers.length, 1);

  // he drives 30 km away; the index follows him
  await b.publishLocation(omar.id, { lat: 32.20, lng: 36.20 });
  assert.ok(haversineM({ lat: 32.20, lng: 36.20 }, ABDOUN) > 8000);

  t = 2000;
  const second = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: ABDOUN, pickupLabel: 'Abdoun', openRide: true,
  });
  assert.equal(second.offers.length, 0, 'out of range — no offer');
});
