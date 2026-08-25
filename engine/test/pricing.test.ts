import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFinalFare, quoteFare } from '../src/domain/pricing.ts';

test('silent quotes: metered when open, exact when routed', () => {
  const open = quoteFare('silent', 'premium', null, null, false, null, true);
  assert.equal(open.metered, true);
  assert.equal(open.perKm, 0.5);

  const q = quoteFare('silent', 'extra_premium', 7200, 1080, true, null, false);
  assert.equal(q.metered, false);
  assert.equal(q.base, 1.7);
  assert.equal(q.distance, 4.32);   // 0.600 × 7.2
  assert.equal(q.time, 1.17);       // 0.065 × 18
  assert.equal(q.musicFee, 1.5);
  assert.equal(q.total, 8.69);
});

test('fixed prices: night 30/60/120, chauffeur hours', () => {
  assert.equal(quoteFare('night_drive', null, null, null, false, 60, false).total, 12);
  assert.equal(quoteFare('night_drive', null, null, null, false, 120, false).total, 21);
  assert.equal(quoteFare('chauffeur', null, null, null, false, 300, false).total, 22);
  assert.throws(() => quoteFare('night_drive', null, null, null, false, 45, false), /NO_FIXED_PRICE/);
});

test('final fare: waiting meter after 5 free minutes, music fee', () => {
  const f = computeFinalFare({
    mode: 'silent', tier: 'extra_premium',
    distanceM: 7200, durationS: 1080, waitingS: 480,   // 8 min waited → 3 billable
    hasPlaylist: true, durationMinutes: null,
  });
  assert.equal(f.base, 1.7);
  assert.equal(f.distance, 4.32);
  assert.equal(f.time, 1.17);
  assert.equal(f.waiting, 0.3);
  assert.equal(f.music, 1.5);
  assert.equal(f.total, 8.99);
});

test('minimum fare floor protects short rides', () => {
  const f = computeFinalFare({
    mode: 'silent', tier: 'standard',
    distanceM: 1000, durationS: 240, waitingS: 0,
    hasPlaylist: false, durationMinutes: null,
  });
  // 1.0 + 0.35 + 0.16 = 1.51 → floored to min fare 2.5
  assert.equal(f.total, 2.5);
});

test('fixed modes bill the fixed price regardless of distance', () => {
  const f = computeFinalFare({
    mode: 'night_drive', tier: null,
    distanceM: 22000, durationS: 3600, waitingS: 300,
    hasPlaylist: true, durationMinutes: 60,
  });
  assert.equal(f.total, 12);
});
