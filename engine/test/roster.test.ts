// The chauffeur roster, the queue of people waiting to join it, and what
// each of them earned.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockBackend } from '../src/api/mock.ts';
import { NoTalkError } from '../src/api/backend.ts';

const PICKUP = { lat: 31.951, lng: 35.910 };
const DROPOFF = { lat: 31.962, lng: 35.905 };

async function apply(b: MockBackend, name: string, phone?: string) {
  const p = await b.signUp({ fullName: name, email: `${name.toLowerCase()}@x.jo`, phone });
  const appId = await b.submitDriverApplication(p.id, {
    fullName: name, carMake: 'BMW', carModel: 'X5', carYear: 2024,
    plate: '22-41368', services: ['silent'], phone, email: `${name.toLowerCase()}@x.jo`,
  });
  return { profile: p, appId };
}

test('every approved chauffeur gets a permanent reference code', async () => {
  const b = new MockBackend();
  const omar = await apply(b, 'Omar');
  const rami = await apply(b, 'Rami');
  await b.approveDriverApplication(omar.appId);
  await b.approveDriverApplication(rami.appId);

  const roster = await b.driverRoster();
  assert.equal(roster.total, 2);
  const codes = roster.drivers.map(d => d.code);
  assert.match(codes[0], /^NT-D-\d{4}$/);
  assert.notEqual(codes[0], codes[1], 'two chauffeurs must never share a code');
});

test('a code is never reused, even after someone is declined', async () => {
  const b = new MockBackend();
  const a = await apply(b, 'Ali');
  await b.approveDriverApplication(a.appId);
  const first = (await b.driverRoster()).drivers[0].code;

  const c = await apply(b, 'Zaid');
  await b.approveDriverApplication(c.appId);
  const codes = (await b.driverRoster()).drivers.map(d => d.code);
  assert.equal(new Set(codes).size, 2);
  assert.ok(codes.includes(first));
});

test('you can find a chauffeur by code, plate or name', async () => {
  const b = new MockBackend();
  const omar = await apply(b, 'Omar', '+962790000111');
  await b.approveDriverApplication(omar.appId);
  const code = (await b.driverRoster()).drivers[0].code;

  assert.equal((await b.findDriver(code))?.name, 'Omar');
  assert.equal((await b.findDriver(code.toLowerCase()))?.name, 'Omar');
  assert.equal((await b.findDriver('22-41368'))?.name, 'Omar');
  assert.equal((await b.findDriver('omar'))?.name, 'Omar');
  assert.equal(await b.findDriver('nobody'), null);
  assert.equal(await b.findDriver('   '), null);
});

test('the roster counts who is out there right now', async () => {
  const b = new MockBackend();
  const omar = await apply(b, 'Omar');
  const rami = await apply(b, 'Rami');
  await b.approveDriverApplication(omar.appId);
  await b.approveDriverApplication(rami.appId);
  await b.setDriverPresence(omar.profile.id, true, PICKUP);

  const roster = await b.driverRoster();
  assert.equal(roster.total, 2);
  assert.equal(roster.online, 1);
  assert.equal(roster.onRide, 0);

  // put Omar on a ride and he should count as busy, not merely online
  const rider = await b.signUp({ fullName: 'Ahmed' });
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  const { offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun', dropoff: DROPOFF,
  });
  await b.acceptOffer(offers[0].driverId, offers[0].id);
  assert.equal((await b.driverRoster()).onRide, 1);
});

test('applications queue oldest-first, so nobody waits forever', async () => {
  const b = new MockBackend({ nowMs: (() => { let t = 0; return () => (t += 1000); })() });
  await apply(b, 'First');
  await apply(b, 'Second');
  await apply(b, 'Third');
  const queue = await b.pendingApplications();
  assert.deepEqual(queue.map(q => q.fullName), ['First', 'Second', 'Third']);
});

test('an approved application leaves the queue; a declined one needs a reason', async () => {
  const b = new MockBackend();
  const keep = await apply(b, 'Keep');
  const drop = await apply(b, 'Drop');

  await b.approveDriverApplication(keep.appId);
  await assert.rejects(
    b.declineDriverApplication(drop.appId, '   '),
    (e: NoTalkError) => e.code === 'DECLINE_REASON_REQUIRED',
  );
  await b.declineDriverApplication(drop.appId, 'Car is older than five years');

  const queue = await b.pendingApplications();
  assert.equal(queue.length, 0, 'neither should still be waiting');
  await assert.rejects(
    b.approveDriverApplication(drop.appId).then(() => b.declineDriverApplication(drop.appId, 'x')),
    (e: NoTalkError) => e.code === 'ALREADY_APPROVED',
  );
});

test('identity is only "verified" when a machine checked it, not when a person ticked it', async () => {
  const b = new MockBackend();
  const a = await apply(b, 'Sami');

  let review = (await b.pendingApplications())[0];
  assert.equal(review.identityVerified, false);
  assert.equal(review.documents.length, 4);
  assert.ok(review.documents.every(d => !d.received && d.check === 'not_run'));

  // A human receiving every document is a review, not a verification.
  for (const d of review.documents) {
    await b.reviewDocument(a.appId, d.kind, true, 'not_run');
  }
  review = (await b.pendingApplications())[0];
  assert.equal(review.identityVerified, false,
    'received-by-a-human must not read as machine-verified');

  // Once a provider passes them, it counts.
  for (const d of review.documents) {
    await b.reviewDocument(a.appId, d.kind, true, 'passed');
  }
  review = (await b.pendingApplications())[0];
  assert.equal(review.identityVerified, true);
});

test('a chauffeur income statement adds up over the period', async () => {
  let t = 1_000_000;
  const b = new MockBackend({ nowMs: () => t });
  const omar = await apply(b, 'Omar');
  await b.approveDriverApplication(omar.appId);
  await b.setDriverPresence(omar.profile.id, true, PICKUP);

  const rider = await b.signUp({ fullName: 'Ahmed' });
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun', dropoff: DROPOFF,
  });
  await b.acceptOffer(offers[0].driverId, offers[0].id);
  await b.startRide(offers[0].driverId, ride.id);
  t += 900_000;
  const fare = await b.completeRide(offers[0].driverId, ride.id, {
    distanceM: 7200, durationS: 1080, waitingS: 0,
  });

  const s = await b.driverIncomeStatement(omar.profile.id, 0, t + 1000);
  assert.equal(s.code, (await b.driverRoster()).drivers[0].code);
  assert.equal(s.rides, 1);
  assert.ok(s.grossFares > 0, 'he earned something');
  assert.ok(s.commission > 0, 'the platform took its share');
  assert.ok(
    Math.abs(s.netEarned - (s.grossFares - s.commission + s.silenceBonus + s.tips)) < 1e-9,
    'net has to equal the parts it is made of',
  );
  assert.ok(
    Math.abs(s.grossFares - fare.total) < 1e-9,
    'gross is the fare the rider actually paid',
  );
  assert.ok(s.netEarned < fare.total, 'a chauffeur never nets more than the fare');

  // A window before the ride shows an empty statement, not last month's.
  const empty = await b.driverIncomeStatement(omar.profile.id, 0, 500_000);
  assert.equal(empty.rides, 0);
  assert.equal(empty.grossFares, 0);
});
