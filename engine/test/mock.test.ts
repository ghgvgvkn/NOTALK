import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockBackend } from '../src/api/mock.ts';
import { NoTalkError } from '../src/api/backend.ts';

const PICKUP = { lat: 31.951, lng: 35.910 };
const DROPOFF = { lat: 31.962, lng: 35.905 };

async function world() {
  let t = 0;
  const clock = { now: () => t, set: (v: number) => { t = v; }, add: (d: number) => { t += d; } };
  const b = new MockBackend({ nowMs: clock.now });

  const rider = await b.signUp({ fullName: 'Ahmed', email: 'a@x.jo' });
  const near = await b.signUp({ fullName: 'Omar' });
  const far = await b.signUp({ fullName: 'Zaid' });

  for (const d of [near, far]) {
    const app = await b.submitDriverApplication(d.id, {
      fullName: d.fullName, carMake: 'Lexus', carModel: 'ES', carYear: 2023,
      plate: '22-00000', services: ['silent', 'night_drive', 'chauffeur'],
    });
    await b.approveDriverApplication(app);
  }
  await b.setDriverPresence(near.id, true, { lat: 31.9515, lng: 35.9105 });  // ~70 m
  await b.setDriverPresence(far.id, true, { lat: 31.96, lng: 35.92 });       // ~1.4 km
  return { b, clock, rider, near, far };
}

test('sign-up defaults to customer; driver only via approved application', async () => {
  const { b, rider, near } = await world();
  assert.equal((await b.getProfile(rider.id)).role, 'rider');
  assert.equal((await b.getProfile(near.id)).role, 'driver');
});

test('no ride without a verified phone number', async () => {
  const { b, rider } = await world();
  await assert.rejects(
    b.requestRide(rider.id, { mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun', dropoff: DROPOFF }),
    (e: NoTalkError) => e.code === 'PHONE_VERIFICATION_REQUIRED',
  );
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  const { offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun', dropoff: DROPOFF,
  });
  assert.ok(offers.length >= 1);
});

test('dispatch offers nearest-first; one accept wins; rider cannot cancel after', async () => {
  const { b, rider, near, far } = await world();
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun', dropoff: DROPOFF,
  });
  assert.equal(offers.length, 2);
  assert.equal(offers[0].driverId, near.id);            // nearest first
  assert.ok(offers[0].distanceKm < offers[1].distanceKm);

  const accepted = await b.acceptOffer(near.id, offers[0].id);
  assert.equal(accepted.status, 'accepted');
  assert.equal((await b.offersForDriver(far.id)).length, 0);   // other offer expired

  await assert.rejects(
    b.riderAbandonRequest(rider.id, ride.id),
    (e: NoTalkError) => e.code === 'CANNOT_CANCEL_AFTER_ACCEPT',
  );
  // …but the driver can, with an audited reason
  await b.driverCancelRide(near.id, ride.id, 'safety_concern');
  assert.equal((await b.getRide(ride.id)).status, 'cancelled_by_driver');
  assert.ok((await b.notifications(rider.id)).some(n => n.title === 'Your driver cancelled'));
});

test('open rides skip the drop-off; playlists need extra premium', async () => {
  const { b, rider } = await world();
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  await assert.rejects(
    b.requestRide(rider.id, { mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun' }),
    (e: NoTalkError) => e.code === 'DROPOFF_OR_OPEN_RIDE_REQUIRED',
  );
  await assert.rejects(
    b.requestRide(rider.id, {
      mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun',
      openRide: true, playlistUrl: 'https://open.spotify.com/playlist/x',
    }),
    (e: NoTalkError) => e.code === 'PLAYLIST_NEEDS_EXTRA_PREMIUM',
  );
  const { ride } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun', openRide: true,
  });
  assert.equal(ride.openRide, true);
  assert.equal(ride.quote?.metered, true);
});

test('the referee: grace → warning → cooldown → rider confirms; bonus forfeited', async () => {
  const { b, clock, rider, near } = await world();
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  clock.set(1000);
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'extra_premium', pickup: PICKUP, pickupLabel: 'Abdoun',
    dropoff: DROPOFF, dropoffLabel: 'Abdali',
    playlistUrl: 'https://open.spotify.com/playlist/midnight', estDistanceM: 7200, estDurationS: 1080,
  });
  await b.acceptOffer(near.id, offers[0].id);
  clock.set(3000);
  await b.startRide(near.id, ride.id);

  const speak = (conf = 0.85) => b.ingestAudioEvent(near.id, {
    rideId: ride.id, sessionId: null, atOffsetMs: clock.now() - 3000,
    kind: 'driver_speech', confidence: conf, speakerSimilarity: 0.95, windows: 3, phase: 'riding',
  });

  clock.set(3000 + 10_000);                       // inside the first minute
  assert.equal((await speak()).verdict, 'exempt_grace_period');
  clock.set(3000 + 90_000);                       // past the grace
  assert.equal((await speak()).verdict, 'driver_warned');
  clock.add(5_000);                               // 5s later
  assert.equal((await speak()).verdict, 'cooldown');
  clock.add(30_000);
  assert.equal((await speak()).verdict, 'pending_rider_confirmation');
  assert.ok((await b.notifications(rider.id)).some(n => n.title === 'Did your driver speak?'));

  const pending = (await b.violationsForRide(ride.id)).find(v => v.status === 'pending_rider_confirmation');
  assert.ok(pending);
  await b.respondViolation(rider.id, pending.id, true);

  clock.add(20 * 60_000);
  const fare = await b.completeRide(near.id, ride.id, { distanceM: 7200, durationS: 1080, waitingS: 480 });
  assert.equal(fare.total, 8.99);                 // 1.7 + 4.32 + 1.17 + 0.3 waiting + 1.5 music

  const w = await b.wallet(near.id);
  assert.equal(w.balance, 6.743);                 // 75% of 8.99, no silence bonus (forfeited)
  assert.ok(!w.ledger.some(l => l.type === 'silence_bonus'));
  assert.equal((await b.getDriver(near.id)).silenceStreak, 0);
});

test('a perfectly silent cash ride: bonus, commission, payout with instant fee', async () => {
  const { b, clock, rider, near } = await world();
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  clock.set(1000);
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'standard', pickup: PICKUP, pickupLabel: 'Abdoun',
    dropoff: DROPOFF, dropoffLabel: 'Abdali', payment: 'cash',
  });
  await b.acceptOffer(near.id, offers[0].id);
  await b.startRide(near.id, ride.id);
  clock.add(15 * 60_000);
  const fare = await b.completeRide(near.id, ride.id, { distanceM: 3000, durationS: 600, waitingS: 0 });
  assert.equal(fare.total, 2.5);                  // floored to standard min fare

  const w = await b.wallet(near.id);
  const cash = w.ledger.find(l => l.type === 'cash_collected');
  const commission = w.ledger.find(l => l.type === 'commission');
  const bonus = w.ledger.find(l => l.type === 'silence_bonus');
  assert.equal(cash?.amount, 2.5);
  assert.equal(cash?.balanceAfter, null);         // cash never touches the balance
  assert.equal(commission?.amount, -0.625);       // 25% of 2.5, deducted from payouts
  assert.equal(bonus?.amount, 0.6);               // perfectly silent → bonus
  assert.equal(w.balance, -0.025);                // -0.625 + 0.6
  assert.equal((await b.getDriver(near.id)).silenceStreak, 1);

  await b.topupWallet(near.id, 20, 'card');       // driver adds float
  await assert.rejects(
    b.requestPayout(near.id, 100, false),
    (e: NoTalkError) => e.code === 'INSUFFICIENT_BALANCE',
  );
  await b.requestPayout(near.id, 10, true);
  const after = await b.wallet(near.id);
  assert.equal(after.balance, 9.475);             // 19.975 − 10 − 0.5 instant fee
  assert.ok(after.ledger.some(l => l.type === 'payout_fee' && l.amount === -0.5));
});

test('speak-approval windows and emergencies exempt the driver', async () => {
  const { b, clock, rider, near } = await world();
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  clock.set(1000);
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun', dropoff: DROPOFF,
  });
  await b.acceptOffer(near.id, offers[0].id);
  await b.startRide(near.id, ride.id);
  clock.add(120_000);

  await b.askToSpeak(near.id, ride.id, 'Roadblock ahead');
  await b.respondSpeakRequest(rider.id, ride.id, true);
  const allowed = await b.ingestAudioEvent(near.id, {
    rideId: ride.id, sessionId: null, atOffsetMs: 120_000, kind: 'driver_speech',
    confidence: 0.9, speakerSimilarity: 0.95, windows: 3, phase: 'riding',
  });
  assert.equal(allowed.verdict, 'exempt_speak_approved');

  clock.add(300_000);                             // window long expired
  await b.emergencyUnmute(rider.id, ride.id);
  const emergency = await b.ingestAudioEvent(near.id, {
    rideId: ride.id, sessionId: null, atOffsetMs: 420_000, kind: 'driver_speech',
    confidence: 0.9, speakerSimilarity: 0.95, windows: 3, phase: 'riding',
  });
  assert.equal(emergency.verdict, 'exempt_emergency');
});

test('night drives with chat on never violate; fixed price bills flat', async () => {
  const { b, clock, rider, near } = await world();
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  clock.set(1000);
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'night_drive', pickup: PICKUP, pickupLabel: 'Rainbow St',
    openRide: true, durationMinutes: 60, chatAllowed: true,
  });
  assert.equal(ride.chatAllowed, true);
  assert.equal(ride.silentMode, false);
  await b.acceptOffer(near.id, offers[0].id);
  await b.startRide(near.id, ride.id);
  clock.add(200_000);
  const r = await b.ingestAudioEvent(near.id, {
    rideId: ride.id, sessionId: null, atOffsetMs: 200_000, kind: 'driver_speech',
    confidence: 0.95, speakerSimilarity: 0.99, windows: 5, phase: 'riding',
  });
  assert.equal(r.verdict, 'logged');
  const fare = await b.completeRide(near.id, ride.id, { distanceM: 18000, durationS: 3600, waitingS: 0 });
  assert.equal(fare.total, 12);
});
