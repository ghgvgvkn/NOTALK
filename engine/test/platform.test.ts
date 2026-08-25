// Surge pricing · push notifications · PSP · supply tools · the control room.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SurgeEngine, applySurge, DEFAULT_SURGE_CONFIG } from '../src/pricing/surge.ts';
import { MockPushAdapter, PushService } from '../src/notify/push.ts';
import { MockPspAdapter, PaymentService, PspError, AUTH_BUFFER } from '../src/payments/psp.ts';
import { DemandHeatmap, IncentiveEngine } from '../src/ops/supply.ts';
import { AdminConsole, PermissionError, permissionsFor, type AdminDataSource } from '../src/ops/admin.ts';
import { SILENT_PRICING } from '../src/domain/pricing.ts';
import type { DriverInfo, Ride, Violation } from '../src/domain/types.ts';

const ABDOUN = { lat: 31.951, lng: 35.910 };
const ABDALI = { lat: 31.962, lng: 35.905 };
const FAR = { lat: 32.30, lng: 36.30 };

// ── SURGE ───────────────────────────────────────────────────────────

test('surge stays at 1x when supply meets demand', () => {
  const s = new SurgeEngine();
  s.recompute([ABDOUN, ABDOUN, ABDOUN], [ABDOUN, ABDOUN, ABDOUN]);
  assert.equal(s.multiplierAt(ABDOUN, 'silent'), 1);
  assert.equal(s.disclosure(1), null);
});

test('surge rises where requests outnumber cars, and never passes the cap', () => {
  const s = new SurgeEngine();
  // 10 requests, 1 car in the same cell
  s.recompute(Array(10).fill(ABDOUN), [ABDOUN]);
  s.recompute(Array(10).fill(ABDOUN), [ABDOUN]);   // second tick: smoothing settles
  const m = s.multiplierAt(ABDOUN, 'silent');
  assert.ok(m > 1, `surged (got ${m})`);
  assert.ok(m <= DEFAULT_SURGE_CONFIG.maxMultiplier, 'never above the cap');
  assert.ok(DEFAULT_SURGE_CONFIG.steps.includes(m), 'snaps to a human step');
  assert.match(s.disclosure(m) as string, /High demand/);
  assert.match(s.disclosure(m, 'ar') as string, /الطلب مرتفع/);
});

test('surge is local — a quiet cell is unaffected by a busy one', () => {
  const s = new SurgeEngine();
  s.recompute(Array(10).fill(ABDOUN), [ABDOUN]);
  s.recompute(Array(10).fill(ABDOUN), [ABDOUN]);
  assert.ok(s.multiplierAt(ABDOUN, 'silent') > 1);
  assert.equal(s.multiplierAt(FAR, 'silent'), 1);
});

test('fixed-price products are exempt; tiny demand never surges', () => {
  const s = new SurgeEngine();
  s.recompute(Array(10).fill(ABDOUN), []);
  s.recompute(Array(10).fill(ABDOUN), []);
  assert.equal(s.multiplierAt(ABDOUN, 'night_drive'), 1);
  assert.equal(s.multiplierAt(ABDOUN, 'chauffeur'), 1);

  const t = new SurgeEngine();
  t.recompute([ABDALI, ABDALI], []);            // 2 requests < minDemand of 3
  t.recompute([ABDALI, ABDALI], []);
  assert.equal(t.multiplierAt(ABDALI, 'silent'), 1);
});

test('ops can pin and clear a surge multiplier', () => {
  const s = new SurgeEngine();
  const cellIdx = s.snapshot();
  assert.equal(cellIdx.length, 0);
  s.recompute([ABDOUN, ABDOUN, ABDOUN], [ABDOUN, ABDOUN, ABDOUN]);
  const cell = s.snapshot()[0].cell;
  s.setOverride(cell, 1.8);
  assert.equal(s.multiplierAt(ABDOUN, 'silent'), 1.8);
  s.setOverride(cell, null);
  assert.equal(s.multiplierAt(ABDOUN, 'silent'), 1);
});

test('surge disclosure keeps the breakdown honest', () => {
  const b = applySurge(5.95, 1.5);
  assert.equal(b.base, 5.95);
  assert.equal(b.total, 8.925);
  assert.equal(b.surgeAmount, 2.975);
  assert.equal(b.multiplier, 1.5);
});

// ── PUSH ────────────────────────────────────────────────────────────

test('push reaches every registered device and prunes dead tokens', async () => {
  const adapter = new MockPushAdapter();
  const push = new PushService(adapter);
  push.register('u1', 'tok_phone', 'ios');
  push.register('u1', 'tok_tablet', 'android');
  push.register('u1', 'tok_phone', 'ios');           // duplicate ignored
  assert.equal(push.tokensFor('u1').length, 2);

  const ok = await push.deliver({ userId: 'u1', kind: 'ride', title: 'Driver on the way', body: 'Silently.' });
  assert.equal(ok, true);
  assert.equal(adapter.outbox[0].to.length, 2);

  push.unregister('tok_tablet');
  assert.equal(push.tokensFor('u1').length, 1);
});

test('ride offers are time-critical and carry a deep link + TTL', async () => {
  const adapter = new MockPushAdapter();
  const push = new PushService(adapter);
  push.register('d1', 'tok_d1', 'android');
  push.register('d2', 'tok_d2', 'ios');
  const delivered = await push.deliverOffers(['d1', 'd2'], 'NT-1042');
  assert.equal(delivered, 2);
  const msg = adapter.outbox[0];
  assert.equal(msg.priority, 'time-critical');
  assert.equal(msg.link, 'notalk://ride/NT-1042');
  assert.ok((msg.ttlSeconds as number) <= 30, 'expires with the offer');
});

test('muting silences chatter but never safety', async () => {
  const adapter = new MockPushAdapter();
  const push = new PushService(adapter);
  push.register('u1', 'tok', 'ios');
  push.setMuted('u1', true);
  assert.equal(await push.deliver({ userId: 'u1', kind: 'wallet', title: 'Top-up', body: '+20' }), false);
  assert.equal(await push.deliver({ userId: 'u1', kind: 'safety', title: 'Route deviation', body: 'Off route' }), true);
});

test('push copy is bilingual', async () => {
  const adapter = new MockPushAdapter();
  const push = new PushService(adapter);
  push.register('u1', 'tok', 'ios');
  await push.deliver({ userId: 'u1', kind: 'violation_check', title: 'x', body: 'y' }, 'ar');
  assert.match(adapter.outbox[0].title, /هل تحدّث سائقك/);
});

test('a user with no device gets no push, and nothing throws', async () => {
  const push = new PushService(new MockPushAdapter());
  assert.equal(await push.deliver({ userId: 'ghost', kind: 'ride', title: 'a', body: 'b' }), false);
});

// ── PSP ─────────────────────────────────────────────────────────────

test('authorize holds a buffered amount, capture takes the real fare', async () => {
  const psp = new MockPspAdapter();
  const pay = new PaymentService(psp);
  const intent = await pay.authorize({
    rideId: 'r1', userId: 'u1', amount: 5.95, currency: 'JOD',
    method: 'card', paymentToken: 'tok_ok', idempotencyKey: 'k1',
  });
  assert.equal(intent.status, 'authorized');
  assert.equal(intent.authorizedAmount, Math.round(5.95 * AUTH_BUFFER * 1000) / 1000);

  const captured = await pay.capture('r1', 6.25, 'k2');   // waiting time added
  assert.equal(captured.status, 'captured');
  assert.equal(captured.capturedAmount, 6.25);
});

test('capture can never exceed what the rider authorized', async () => {
  const pay = new PaymentService(new MockPspAdapter());
  await pay.authorize({
    rideId: 'r2', userId: 'u1', amount: 5, currency: 'JOD',
    method: 'card', paymentToken: 'tok_ok', idempotencyKey: 'a',
  });
  await assert.rejects(pay.capture('r2', 999, 'b'),
    (e: PspError) => e.code === 'CAPTURE_EXCEEDS_AUTHORIZATION');
});

test('idempotency: a retried authorization never double-charges', async () => {
  const psp = new MockPspAdapter();
  const pay = new PaymentService(psp);
  const a = await pay.authorize({
    rideId: 'r3', userId: 'u1', amount: 4, currency: 'JOD',
    method: 'apple_pay', paymentToken: 'tok_ok', idempotencyKey: 'same',
  });
  const b = await pay.authorize({
    rideId: 'r3', userId: 'u1', amount: 4, currency: 'JOD',
    method: 'apple_pay', paymentToken: 'tok_ok', idempotencyKey: 'same',
  });
  assert.equal(a.id, b.id);
  assert.equal(psp.calls.filter(c => c.op === 'authorize').length, 1);
});

test('declined cards fail loudly and cleanly', async () => {
  const pay = new PaymentService(new MockPspAdapter());
  await assert.rejects(pay.authorize({
    rideId: 'r4', userId: 'u1', amount: 4, currency: 'JOD',
    method: 'card', paymentToken: 'tok_decline', idempotencyKey: 'd',
  }), (e: PspError) => e.code === 'card_declined');
  assert.equal(pay.intentFor('r4')?.status, 'failed');
});

test('cancelled ride voids the hold — the rider pays nothing', async () => {
  const pay = new PaymentService(new MockPspAdapter());
  await pay.authorize({
    rideId: 'r5', userId: 'u1', amount: 7, currency: 'JOD',
    method: 'card', paymentToken: 'tok_ok', idempotencyKey: 'v1',
  });
  const voided = await pay.voidAuthorization('r5', 'v2');
  assert.equal(voided.status, 'voided');
  assert.equal(voided.authorizedAmount, 0);
});

test('refunds are bounded by what was captured, and reconcile by webhook', async () => {
  const pay = new PaymentService(new MockPspAdapter());
  await pay.authorize({
    rideId: 'r6', userId: 'u1', amount: 10, currency: 'JOD',
    method: 'card', paymentToken: 'tok_ok', idempotencyKey: 'x1',
  });
  await pay.capture('r6', 10, 'x2');
  await pay.refund('r6', 4, 'x3');
  assert.equal(pay.intentFor('r6')?.refundedAmount, 4);
  await assert.rejects(pay.refund('r6', 50, 'x4'),
    (e: PspError) => e.code === 'REFUND_EXCEEDS_CAPTURE');

  const ref = pay.intentFor('r6')?.pspRef as string;
  assert.equal(pay.reconcile(ref, 'captured', 10), true);
  assert.equal(pay.reconcile('unknown_ref', 'captured'), false);
});

// ── SUPPLY TOOLS ────────────────────────────────────────────────────

test('heatmap marks hot cells and points a driver at the nearest one', () => {
  const hm = new DemandHeatmap();
  const cells = hm.build(
    [...Array(6).fill(ABDOUN), ABDALI],
    [ABDALI, ABDALI],
    () => 1.5,
  );
  const hot = cells.find(c => c.level === 'hot');
  assert.ok(hot, 'a hot cell exists');
  assert.match(hot.hint, /1\.5x|Very busy/);
  const suggestion = hm.suggestion(FAR, cells);
  assert.ok(suggestion && suggestion.level !== 'quiet');
});

test('quests pay once, and only when actually complete', () => {
  const inc = new IncentiveEngine();
  const q = inc.createQuest({
    title: '12 silent rides', metric: 'silent_rides', target: 12, reward: 15,
    startsAtMs: 0, endsAtMs: 10_000,
  });
  const partial = inc.progressFor(500, { rides: 9, silentRides: 9, peakRides: 2, silenceStreak: 9 });
  assert.equal(partial[0].complete, false);
  assert.match(partial[0].label, /3 more/);
  assert.equal(inc.claim('d1', 500, { rides: 9, silentRides: 9, peakRides: 2, silenceStreak: 9 }), 0);

  const done = { rides: 12, silentRides: 12, peakRides: 4, silenceStreak: 12 };
  assert.equal(inc.claim('d1', 500, done), 15);
  assert.equal(inc.claim('d1', 500, done), 0, 'paid only once');
  assert.equal(inc.hasPaid('d1', q.id), true);

  // outside the window nothing is active
  assert.equal(inc.progressFor(50_000, done).length, 0);
});

// ── THE CONTROL ROOM ────────────────────────────────────────────────

function makeSource(): { src: AdminDataSource; rides: Ride[]; drivers: DriverInfo[]; violations: Violation[] } {
  const mkRide = (over: Partial<Ride>): Ride => ({
    id: 'x', code: 'NT-0', riderId: 'rider1', driverId: 'd1', mode: 'silent', tier: 'premium',
    status: 'in_progress', openRide: false, pickup: ABDOUN, pickupLabel: 'Abdoun Circle',
    dropoff: ABDALI, dropoffLabel: 'Abdali', playlistUrl: null, chatAllowed: false,
    silentMode: true, durationMinutes: null, payment: 'apple_pay', quote: null,
    fare: { base: 1.4, distance: 3, time: 1, waiting: 0, music: 0, total: 5.95, currency: 'JOD' },
    cancelReason: null, scheduledForMs: null, stops: [], promoCode: null, discountPct: 0,
    requestedAtMs: Date.now() - 60_000, acceptedAtMs: Date.now() - 50_000,
    startedAtMs: Date.now() - 40_000, completedAtMs: null, ...over,
  });
  const rides: Ride[] = [
    mkRide({ id: 'ride1', code: 'NT-1042' }),
    mkRide({ id: 'ride2', code: 'NT-1043', driverId: 'd2', status: 'completed', completedAtMs: Date.now() }),
    mkRide({ id: 'ride3', code: 'NT-1044', driverId: 'd2', status: 'cancelled_by_driver',
      pickupLabel: 'Sweifieh', dropoffLabel: 'Abdoun Circle' }),
  ];
  const mkDriver = (id: string, over: Partial<DriverInfo>): DriverInfo => ({
    userId: id, code: 'NT-D-1001', carMake: 'BMW', carModel: 'X5', carYear: 2024, plate: '22-1',
    services: ['silent'], online: true, silenceScore: 99, silenceStreak: 12,
    totalRides: 80, ratingDriving: 4.9, ratingSilence: 5, location: ABDOUN, ...over,
  });
  const drivers: DriverInfo[] = [
    mkDriver('d1', {}),
    mkDriver('d2', { silenceScore: 42, silenceStreak: 0, totalRides: 20, ratingDriving: 3.4, online: false }),
  ];
  const violations: Violation[] = [
    { id: 'v1', rideId: 'ride2', driverId: 'd2', status: 'confirmed',
      isWarning: false, bonusForfeited: true, createdAtMs: Date.now() },
  ];
  const names: Record<string, string> = { rider1: 'Ahmed', d1: 'Omar', d2: 'Zaid' };
  const pricing = JSON.parse(JSON.stringify(SILENT_PRICING));
  const surge = new SurgeEngine();
  return {
    rides, drivers, violations,
    src: {
      rides: () => rides,
      drivers: () => drivers,
      nameOf: id => names[id] ?? id,
      violations: () => violations,
      driverLocation: id => drivers.find(d => d.userId === id)?.location ?? null,
      surge: () => surge,
      pricing: () => pricing,
    },
  };
}

test('roles gate what staff can do', () => {
  const { src } = makeSource();
  const admin = new AdminConsole(src);
  const owner = admin.addStaff('Ahmed', 'owner');
  const agent = admin.addStaff('Layla', 'support_agent');
  const viewer = admin.addStaff('Intern', 'viewer');

  assert.ok(admin.can(owner.id, 'edit_pricing'));
  assert.ok(!admin.can(agent.id, 'edit_pricing'));
  assert.ok(!admin.can(viewer.id, 'refund'));
  assert.throws(() => admin.updatePricing(agent.id, 'premium', { perKm: 9 }), PermissionError);
  assert.ok(permissionsFor('dispatcher').includes('reassign_ride'));

  admin.deactivateStaff(owner.id, viewer.id);
  assert.ok(!admin.can(viewer.id, 'view_live'), 'deactivated staff lose access');
});

test('live board shows every active ride, car position and ETA — incidents first', () => {
  const { src } = makeSource();
  const admin = new AdminConsole(src);
  const owner = admin.addStaff('Ahmed', 'owner');
  const live = admin.liveRides(owner.id);
  assert.equal(live.length, 1);
  assert.equal(live[0].code, 'NT-1042');
  assert.equal(live[0].driverName, 'Omar');
  assert.deepEqual(live[0].driverLocation, ABDOUN);
  assert.ok((live[0].etaMinutes as number) >= 1);

  admin.raiseIncident({ rideId: 'ride1', rideCode: 'NT-1042', kind: 'sos', summary: 'Rider pressed SOS' });
  assert.equal(admin.liveRides(owner.id)[0].hasIncident, true);
});

test('security incidents: raise → acknowledge → resolve, criticals on top', () => {
  const { src } = makeSource();
  const admin = new AdminConsole(src);
  const owner = admin.addStaff('Ahmed', 'owner');
  admin.raiseIncident({ rideId: 'ride1', kind: 'route_deviation', summary: '2 km off route' });
  const sos = admin.raiseIncident({ rideId: 'ride1', kind: 'sos', summary: 'SOS pressed' });

  const open = admin.incidents(owner.id, { openOnly: true });
  assert.equal(open[0].kind, 'sos', 'critical sorts first');
  assert.equal(open[0].severity, 'critical');

  admin.acknowledgeIncident(owner.id, sos.id);
  admin.resolveIncident(owner.id, sos.id, 'Called rider, false alarm');
  assert.equal(admin.incidents(owner.id, { openOnly: true }).length, 1);
  assert.ok(admin.audit_log(owner.id).some(a => a.action === 'incident.resolve'));
});

test('support queue puts due call-backs first and closes out', () => {
  let t = 10_000;
  const { src } = makeSource();
  const admin = new AdminConsole(src, { nowMs: () => t });
  const owner = admin.addStaff('Ahmed', 'owner');

  admin.openTicket({ userId: 'rider1', userName: 'Ahmed', channel: 'chat', subject: 'Lost phone' });
  const call = admin.openTicket({
    userId: 'rider1', userName: 'Ahmed', rideCode: 'NT-1042', channel: 'phone',
    subject: 'Called about fare', followUpAtMs: 9_000,
  });
  const queue = admin.supportQueue(owner.id);
  assert.equal(queue[0].id, call.id, 'the overdue call-back is first');
  assert.equal(queue.length, 2);

  admin.assignTicket(owner.id, call.id, owner.id);
  admin.addTicketNote(owner.id, call.id, 'Called back, explained waiting fee', null);
  admin.resolveTicket(owner.id, call.id, 'Resolved, JD 1 goodwill');
  assert.equal(admin.supportQueue(owner.id).length, 1);
});

test('ride lookup by code gives support the whole picture', () => {
  const { src } = makeSource();
  const admin = new AdminConsole(src);
  const owner = admin.addStaff('Ahmed', 'owner');
  admin.raiseIncident({ rideId: 'ride1', rideCode: 'NT-1042', kind: 'dispute', summary: 'Fare disputed' });
  admin.openTicket({ userId: 'rider1', userName: 'Ahmed', rideCode: 'NT-1042', channel: 'phone', subject: 'Fare' });

  const detail = admin.rideDetail(owner.id, 'NT-1042');
  assert.ok(detail);
  assert.equal(detail.riderName, 'Ahmed');
  assert.equal(detail.incidents.length, 1);
  assert.equal(detail.tickets.length, 1);
  assert.equal(admin.rideDetail(owner.id, 'NT-9999'), null);
});

test('driver rankings separate the best from the worst', () => {
  const { src } = makeSource();
  const admin = new AdminConsole(src);
  const owner = admin.addStaff('Ahmed', 'owner');
  admin.noteCancellation('d2');
  const { top, worst, all } = admin.driverRankings(owner.id);
  assert.equal(all.length, 2);
  assert.equal(top[0].name, 'Omar');
  assert.equal(worst[0].name, 'Zaid');
  assert.equal(worst[0].violations, 1);
  assert.equal(worst[0].cancellations, 1);
  assert.ok(top[0].standing > worst[0].standing);
});

test('fleet counts cars, who is online, who is driving; suspension works', () => {
  const { src } = makeSource();
  const admin = new AdminConsole(src);
  const owner = admin.addStaff('Ahmed', 'owner');
  const f = admin.fleet(owner.id);
  assert.equal(f.totalDrivers, 2);
  assert.equal(f.onlineNow, 1);
  assert.equal(f.onRideNow, 1);
  assert.equal(f.byService.silent, 2);

  admin.suspendDriver(owner.id, 'd2', 'Repeated silence violations');
  assert.equal(admin.isSuspended('d2'), true);
  assert.equal(admin.fleet(owner.id).suspended, 1);
  admin.reinstateDriver(owner.id, 'd2');
  assert.equal(admin.isSuspended('d2'), false);
});

test('top places rank by traffic and carry revenue', () => {
  const { src } = makeSource();
  const admin = new AdminConsole(src);
  const owner = admin.addStaff('Ahmed', 'owner');
  const places = admin.topPlaces(owner.id);
  assert.equal(places[0].label, 'Abdoun Circle');
  assert.ok(places[0].total >= 3);
  assert.ok(places[0].revenue > 0);
});

test('pricing is editable live, surge is controllable, and it is all audited', () => {
  const { src } = makeSource();
  const admin = new AdminConsole(src);
  const owner = admin.addStaff('Ahmed', 'owner');

  const before = admin.pricing(owner.id).premium.perKm;
  const after = admin.updatePricing(owner.id, 'premium', { perKm: 0.65 });
  assert.equal(after.perKm, 0.65);
  assert.notEqual(after.perKm, before);
  assert.throws(() => admin.updatePricing(owner.id, 'nope', { perKm: 1 }), /UNKNOWN_TIER/);

  admin.setSurgeEnabled(owner.id, false);
  admin.setSurgeOverride(owner.id, '70:3559', 1.5);
  const log = admin.audit_log(owner.id);
  assert.ok(log.some(a => a.action === 'pricing.update'));
  assert.ok(log.some(a => a.action === 'surge.override'));
  assert.ok(log.every(a => a.staffId === owner.id));
});

test('overview is the number the founder looks at first', () => {
  const { src } = makeSource();
  const admin = new AdminConsole(src);
  const owner = admin.addStaff('Ahmed', 'owner');
  admin.raiseIncident({ rideId: 'ride1', kind: 'sos', summary: 'SOS' });
  admin.openTicket({ userId: 'rider1', userName: 'Ahmed', channel: 'phone',
    subject: 'call me', followUpAtMs: Date.now() - 1000 });

  const o = admin.overview(owner.id);
  assert.equal(o.activeNow, 1);
  assert.equal(o.completedToday, 1);
  assert.equal(o.cancelledToday, 1);
  assert.equal(o.revenueToday, 5.95);
  assert.equal(o.onlineDrivers, 1);
  assert.equal(o.criticalIncidents, 1);
  assert.equal(o.callsToReturn, 1);
  assert.equal(o.perfectlySilentPct, 0, 'the one completed ride had a violation');
  assert.ok(o.avgPickupEtaMin >= 0);
});
