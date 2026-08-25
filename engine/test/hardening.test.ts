// Fraud & abuse · compliance & insurance · venue queues · analytics.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RiskEngine, RISK_THRESHOLDS, detectCollusion, detectFakeAccounts,
  detectPaymentAbuse, detectSpoofing, type GpsPing, type RideFact,
} from '../src/safety/fraud.ts';
import {
  ComplianceRegistry, TripInsurance, buildLtrcReport, ltrcReportCsv,
  MAX_VEHICLE_AGE_YEARS,
} from '../src/ops/compliance.ts';
import { QAIA, VenueQueue } from '../src/dispatch/queue.ts';
import {
  buildCohorts, buildFunnel, dailySeries, unitEconomics, worstDropOff,
} from '../src/analytics/metrics.ts';

const T0 = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const ABDOUN = { lat: 31.951, lng: 35.910 };

// ── GPS SPOOFING ────────────────────────────────────────────────────

test('teleporting between fixes is physically impossible — flagged critical', () => {
  const pings: GpsPing[] = [
    { atMs: T0, location: ABDOUN },
    { atMs: T0 + 10_000, location: { lat: 32.55, lng: 35.85 } },   // ~67 km in 10 s
  ];
  const flags = detectSpoofing('d1', pings);
  const tp = flags.find(f => f.code === 'gps_teleport');
  assert.ok(tp, 'teleport caught');
  assert.equal(tp.severity, 'critical');
  assert.match(tp.detail, /km\/h/);
});

test('mock providers and fabricated accuracy are caught', () => {
  const flags = detectSpoofing('d1', [
    { atMs: T0, location: ABDOUN, mocked: true, accuracyM: 0.2 },
  ]);
  assert.ok(flags.some(f => f.code === 'gps_mock_provider' && f.severity === 'critical'));
  assert.ok(flags.some(f => f.code === 'gps_impossible_accuracy'));
});

test('a frozen location while "driving" is flagged; normal driving is not', () => {
  const frozen: GpsPing[] = Array.from({ length: 8 }, (_, i) => ({
    atMs: T0 + i * 5000, location: ABDOUN, accuracyM: 8,
  }));
  assert.ok(detectSpoofing('d1', frozen).some(f => f.code === 'gps_frozen'));

  // a real 40 km/h drive produces no flags at all
  const real: GpsPing[] = Array.from({ length: 8 }, (_, i) => ({
    atMs: T0 + i * 5000, location: { lat: 31.951 + i * 0.0005, lng: 35.910 }, accuracyM: 9,
  }));
  assert.equal(detectSpoofing('d1', real).length, 0);
});

// ── COLLUSION ───────────────────────────────────────────────────────

const ride = (over: Partial<RideFact>): RideFact => ({
  rideId: 'r', riderId: 'rider1', driverId: 'd1', distanceM: 6000, durationS: 900,
  fare: 6, bonusPaid: 0.6, completedAtMs: T0, ...over,
});

test('bonus farming: fake short rides between the same pair', () => {
  const rides = [
    ride({ rideId: 'a', distanceM: 120, durationS: 40 }),
    ride({ rideId: 'b', distanceM: 90, durationS: 35 }),
    ride({ rideId: 'c', distanceM: 200, durationS: 60 }),
    ride({ rideId: 'd' }),
  ];
  const flags = detectCollusion(rides, T0 + 1000);
  const farm = flags.find(f => f.code === 'collusion_bonus_farming');
  assert.ok(farm, 'farming caught');
  assert.equal(farm.severity, 'critical');
  assert.ok(flags.some(f => f.code === 'collusion_repeat_pair'));
});

test('cancel-after-arrival farming is caught; honest repeat customers are not', () => {
  const cancels = Array.from({ length: 3 }, (_, i) =>
    ride({ rideId: 'c' + i, cancelledAfterArrival: true }));
  assert.ok(detectCollusion(cancels, T0 + 1000).some(f => f.code === 'collusion_cancel_farming'));

  // a normal commuter: 3 real rides with the same chauffeur, nothing suspicious
  const honest = Array.from({ length: 3 }, (_, i) =>
    ride({ rideId: 'h' + i, distanceM: 7200, durationS: 1080 }));
  const flags = detectCollusion(honest, T0 + 1000);
  assert.equal(flags.length, 0, 'no false positive on a loyal rider');
});

// ── PAYMENT & ACCOUNTS ──────────────────────────────────────────────

test('card testing and card velocity are detected', () => {
  const attempts = Array.from({ length: 5 }, (_, i) => ({
    userId: 'u1', atMs: T0 + i * 1000, ok: false, cardFingerprint: 'card_' + i,
  }));
  const flags = detectPaymentAbuse('u1', attempts, T0 + 10_000);
  assert.ok(flags.some(f => f.code === 'payment_card_testing' && f.severity === 'critical'));
  assert.ok(flags.some(f => f.code === 'payment_card_velocity'));

  // one honest decline then a success = nothing
  assert.equal(detectPaymentAbuse('u2', [
    { userId: 'u2', atMs: T0, ok: false, cardFingerprint: 'c1' },
    { userId: 'u2', atMs: T0 + 5000, ok: true, cardFingerprint: 'c1' },
  ], T0 + 10_000).length, 0);
});

test('promo farming from one device is critical; a shared office IP is only noted', () => {
  const device = Array.from({ length: 3 }, (_, i) => ({
    userId: 'u' + i, atMs: T0 + i * 1000, deviceId: 'dev_1',
    ip: '1.1.1.' + i, phone: '+96279000000' + i, promoUsed: 'QUIET10',
  }));
  const flags = detectFakeAccounts(device, T0 + 5000);
  const farm = flags.find(f => f.code === 'account_device_farm');
  assert.ok(farm && farm.severity === 'critical');

  const office = Array.from({ length: 6 }, (_, i) => ({
    userId: 'o' + i, atMs: T0 + i * 1000, deviceId: 'dev_' + i,
    ip: '9.9.9.9', phone: '+96278000000' + i, promoUsed: null,
  }));
  const ipFlags = detectFakeAccounts(office, T0 + 5000);
  assert.ok(ipFlags.some(f => f.code === 'account_ip_velocity' && f.severity === 'medium'));
  assert.ok(!ipFlags.some(f => f.severity === 'critical'), 'shared IP alone is not an accusation');
});

// ── RISK ENGINE ─────────────────────────────────────────────────────

test('risk engine scores, escalates and never auto-punishes', () => {
  const engine = new RiskEngine();
  const light = engine.ingest(detectSpoofing('d9', [
    { atMs: T0, location: ABDOUN, accuracyM: 8 },
    { atMs: T0 + 5000, location: ABDOUN, accuracyM: 8 },
  ]), T0);
  assert.equal(light.length, 0, 'clean driving opens no case');

  // ONE teleport opens a review, not a ban — real GPS does jump in urban
  // canyons, and a wrong ban costs a chauffeur their income.
  const cases = engine.ingest(detectSpoofing('d9', [
    { atMs: T0, location: ABDOUN },
    { atMs: T0 + 5000, location: { lat: 32.6, lng: 36.4 } },
  ]), T0);
  assert.equal(cases.length, 1);
  assert.ok(cases[0].score >= RISK_THRESHOLDS.review);
  assert.equal(cases[0].decision, 'review');
  assert.equal(cases[0].status, 'open', 'a human still decides');

  // Corroborating evidence escalates it to a block.
  const escalated = engine.ingest(detectSpoofing('d9', [
    { atMs: T0 + 10_000, location: ABDOUN, mocked: true },
  ]), T0 + 10_000);
  assert.equal(escalated[0].decision, 'block');
  assert.ok(escalated[0].score >= RISK_THRESHOLDS.block);

  assert.equal(engine.openCases().length, 1);
  assert.equal(engine.resolve('d9', 'cleared')?.status, 'cleared');
  assert.equal(engine.openCases().length, 0);
});

test('repeated identical signals count less than varied ones', () => {
  const a = new RiskEngine();
  const same = { code: 'gps_frozen', severity: 'medium' as const, subject: 's', detail: 'x', score: 15, atMs: T0 };
  a.ingest([same, { ...same }, { ...same }], T0);
  const repeatedScore = a.caseFor('s')?.score ?? 0;

  const b = new RiskEngine();
  b.ingest([
    same,
    { ...same, code: 'gps_time_travel' },
    { ...same, code: 'account_ip_velocity' },
  ], T0);
  const variedScore = b.caseFor('s')?.score ?? 0;
  assert.ok(variedScore > repeatedScore, 'three different signals outweigh one repeated three times');
});

// ── COMPLIANCE ──────────────────────────────────────────────────────

test('expired or missing documents take a chauffeur off the road', () => {
  const reg = new ComplianceRegistry({ nowMs: () => T0 });
  reg.upsert({ driverId: 'd1', kind: 'licence', reference: 'L1', expiresAtMs: T0 + 200 * DAY, verifiedAtMs: T0 });
  reg.upsert({ driverId: 'd1', kind: 'registration', reference: 'R1', expiresAtMs: T0 + 200 * DAY, verifiedAtMs: T0 });
  reg.upsert({ driverId: 'd1', kind: 'insurance', reference: 'I1', expiresAtMs: T0 - DAY, verifiedAtMs: T0 });

  const gate = reg.canDrive('d1');
  assert.equal(gate.ok, false);
  assert.ok(gate.reasons.some(r => r.includes('insurance expired')));
  assert.ok(gate.reasons.some(r => r.includes('police clearance missing')));

  reg.upsert({ driverId: 'd1', kind: 'insurance', reference: 'I2', expiresAtMs: T0 + 300 * DAY, verifiedAtMs: T0 });
  reg.upsert({ driverId: 'd1', kind: 'police_clearance', reference: 'P1', expiresAtMs: T0 + 300 * DAY, verifiedAtMs: T0 });
  assert.equal(reg.canDrive('d1').ok, true);
});

test('vehicle age limit is enforced, and expiries are surfaced before they bite', () => {
  const reg = new ComplianceRegistry({ nowMs: () => T0 });
  for (const kind of ['licence', 'registration', 'insurance', 'police_clearance'] as const) {
    reg.upsert({ driverId: 'd2', kind, reference: 'x', expiresAtMs: T0 + 300 * DAY, verifiedAtMs: T0 });
  }
  const thisYear = new Date(T0).getUTCFullYear();
  assert.equal(reg.canDrive('d2', thisYear - 2).ok, true);
  const tooOld = reg.canDrive('d2', thisYear - (MAX_VEHICLE_AGE_YEARS + 2));
  assert.equal(tooOld.ok, false);
  assert.ok(tooOld.reasons.some(r => r.includes('years old')));

  reg.upsert({ driverId: 'd2', kind: 'insurance', reference: 'soon', expiresAtMs: T0 + 10 * DAY, verifiedAtMs: T0 });
  const soon = reg.expiringSoon();
  assert.ok(soon.some(d => d.kind === 'insurance' && d.status === 'expiring' && d.daysLeft === 10));
});

test('every completed ride carries an insurance record — gaps are found', () => {
  const ins = new TripInsurance();
  ins.attach({ rideId: 'r1', rideCode: 'NT-1042', driverId: 'd1',
    policyRef: 'POL-99', insurer: 'Jordan Insurance', coverageJod: 50000, startedAtMs: T0 });
  assert.equal(ins.forRide('r1')?.policyRef, 'POL-99');
  assert.equal(ins.close('r1', T0 + 1000)?.endedAtMs, T0 + 1000);
  assert.deepEqual(ins.uninsured(['r1', 'r2']), ['r2']);
});

test('LTRC report totals the period and exports as CSV', () => {
  const rides = [
    { status: 'completed', distanceM: 7200, fare: 5.95, completedAtMs: T0 + DAY },
    { status: 'completed', distanceM: 3000, fare: 4.00, completedAtMs: T0 + 2 * DAY },
    { status: 'cancelled_by_driver', distanceM: 0, fare: 0, completedAtMs: T0 + 2 * DAY },
    { status: 'completed', distanceM: 9000, fare: 9.00, completedAtMs: T0 + 90 * DAY }, // outside
  ];
  const r = buildLtrcReport({
    licenceNumber: 'LTRC-SA-2026-0184', periodStartMs: T0, periodEndMs: T0 + 30 * DAY,
    rides, activeVehicles: 34, activeDrivers: 31, incidents: 2, takeRate: 0.25,
  });
  assert.equal(r.totalRides, 3);
  assert.equal(r.completedRides, 2);
  assert.equal(r.cancelledRides, 1);
  assert.equal(r.totalDistanceKm, 10.2);
  assert.equal(r.grossRevenueJod, 9.95);
  assert.equal(r.platformCommissionJod, 2.488);
  const csv = ltrcReportCsv(r);
  assert.match(csv, /licence_number,LTRC-SA-2026-0184/);
  assert.match(csv, /completed_rides,2/);
});

// ── VENUE QUEUES ────────────────────────────────────────────────────

test('airport queue is FIFO — waiting longest wins, not closest', () => {
  let t = T0;
  const q = new VenueQueue(QAIA, { nowMs: () => t });
  const atGate = { lat: 31.7228, lng: 35.9935 };

  q.join('first', atGate); t += 60_000;
  q.join('second', atGate); t += 60_000;
  q.join('third', atGate);

  assert.equal(q.depth, 3);
  assert.equal(q.positionOf('second'), 2);
  assert.equal(q.peek()?.driverId, 'first');
  assert.equal(q.callNext()?.driverId, 'first');
  assert.equal(q.peek()?.driverId, 'second', 'the line advances');
  assert.equal(q.positionOf('third'), 2);
});

test('you must be at the airport to join, and leaving loses your place', () => {
  let t = T0;
  const q = new VenueQueue(QAIA, { nowMs: () => t });
  const far = q.join('cheater', ABDOUN);                 // 40 km away in Amman
  assert.equal(far.ok, false);
  assert.equal(far.reason, 'OUTSIDE_VENUE');

  q.join('honest', { lat: 31.7228, lng: 35.9935 });
  assert.equal(q.positionOf('honest'), 1);
  assert.equal(q.heartbeat('honest', ABDOUN), false, 'drifted out of the fence');
  assert.equal(q.positionOf('honest'), null);
});

test('declining sends you to the back; a sleeping phone is swept out', () => {
  let t = T0;
  const q = new VenueQueue(QAIA, { nowMs: () => t });
  const gate = { lat: 31.7228, lng: 35.9935 };
  q.join('a', gate); q.join('b', gate); q.join('c', gate);
  assert.equal(q.sendToBack('a'), 3);
  assert.equal(q.peek()?.driverId, 'b');

  const s = q.status('c', 4);
  assert.equal(s?.position, 2);
  assert.equal(s?.etaMinutes, 4);

  t += QAIA.staleAfterMs + 1000;
  q.heartbeat('b', gate);                                 // only b is still awake
  assert.deepEqual(q.sweep().sort(), ['a', 'c']);
  assert.equal(q.depth, 1);
});

// ── ANALYTICS ───────────────────────────────────────────────────────

test('funnel shows conversion and names the worst leak', () => {
  const stages = buildFunnel({
    appOpens: 1000, quotesViewed: 620, ridesRequested: 300,
    ridesOffered: 290, ridesAccepted: 250, ridesCompleted: 240,
  });
  assert.equal(stages[0].conversion, 1);
  assert.equal(stages[1].conversion, 0.62);
  assert.equal(stages[2].dropOff, 320);
  const worst = worstDropOff(stages);
  // 380 lost between opening the app and seeing a price — bigger than the 320
  // lost at the request step, so that is where next week's work goes.
  assert.equal(worst?.stage, 'Price viewed');
  assert.equal(worst?.dropOff, 380);
});

test('cohorts measure whether riders come back', () => {
  const WEEK = 7 * DAY;
  const base = Math.floor(T0 / WEEK) * WEEK;
  const events = [
    { riderId: 'a', atMs: base + DAY },
    { riderId: 'b', atMs: base + DAY },
    { riderId: 'a', atMs: base + WEEK + DAY },     // 'a' returns in week 1
  ];
  const rows = buildCohorts(events, base + 3 * WEEK, 3);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].size, 2);
  assert.equal(rows[0].retention[0], 1);
  assert.equal(rows[0].retention[1], 0.5);
  assert.equal(rows[0].retention[2], 0);
});

test('unit economics reveal when a ride quietly loses money', () => {
  const healthy = unitEconomics({
    grossFare: 5.95, takeRate: 0.25, silenceBonusPaid: 0.6,
    paymentFeeRate: 0.025, variableCostPerRide: 0.1,
  });
  assert.equal(healthy.driverPayout, 4.463);
  assert.equal(healthy.platformRevenue, 1.487);
  assert.equal(healthy.underwater, false);
  assert.ok(healthy.contributionMargin > 0);

  // heavy promo + bonus on a cheap ride → negative
  const bad = unitEconomics({
    grossFare: 3.0, takeRate: 0.25, silenceBonusPaid: 0.6,
    paymentFeeRate: 0.025, variableCostPerRide: 0.2, promoDiscount: 1.0,
  });
  assert.equal(bad.underwater, true, 'discounted short rides are loss-making');
  assert.ok(bad.contributionMargin < 0);
});

test('daily series buckets rides, revenue and silence rate', () => {
  const rides = [
    { completedAtMs: T0, fare: 5, clean: true },
    { completedAtMs: T0 + 1000, fare: 7, clean: false },
    { completedAtMs: T0 - DAY, fare: 4, clean: true },
  ];
  const series = dailySeries(rides, 3, T0);
  assert.equal(series.length, 3);
  const today = series[series.length - 1];
  assert.equal(today.rides, 2);
  assert.equal(today.revenue, 12);
  assert.equal(today.silentPct, 50);
});
