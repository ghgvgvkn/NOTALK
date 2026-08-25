// Tests for the upgrade round: rider-spoke-first rule, anti-framing security,
// ride-start voice check, re-enrollment lock, and the international-app
// features (tips, promos, scheduled rides, route-deviation alerts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockBackend } from '../src/api/mock.ts';
import { NoTalkError } from '../src/api/backend.ts';
import { DEFAULT_DETECTOR_CONFIG as CFG } from '../src/detector/config.ts';
import { decideDriverSpeech } from '../src/detector/decision.ts';
import { ClassifierMusicGate } from '../src/detector/musicGate.ts';
import { SilenceMonitor, type MonitorEvent } from '../src/detector/pipeline.ts';
import { SpeakerVerifier } from '../src/detector/speaker.ts';
import { EnergyVad } from '../src/detector/vad.ts';
import { ROUTE_DEVIATION_ALERT_M, corridorDeviationM } from '../src/domain/safety.ts';

const DRIVER = [1, 0];
const PASSENGER = [0, 1];
const START = 1_000_000;
const PICKUP = { lat: 31.951, lng: 35.910 };
const DROPOFF = { lat: 31.962, lng: 35.905 };

// ── the founder's rider-first rule ──────────────────────────────────

test('referee: rider spoke first → the driver may answer; window expires', () => {
  const ctx = {
    nowMs: START + 120_000, rideStatus: 'in_progress' as const,
    rideStartedAtMs: START, phase: 'riding' as const,
    chatAllowed: false, silentMode: true,
    lastDecisionAtMs: null, priorDecisions: 0,
    speakApprovedAtMs: null, emergencyActive: false,
    riderCallActiveUntilMs: null,
    lastRiderSpeechAtMs: START + 110_000,           // rider spoke 10s ago
  };
  const obs = { confidence: 0.85, speakerSimilarity: 0.9, windows: 3 };
  assert.equal(decideDriverSpeech(CFG, ctx, obs), 'exempt_rider_initiated');
  // 40s after the rider spoke (window is 30s) → the driver is speaking FIRST → alarm
  assert.equal(
    decideDriverSpeech(CFG, { ...ctx, lastRiderSpeechAtMs: START + 80_000 }, obs),
    'driver_warned',
  );
  // rule switched off in config → no exemption
  assert.equal(
    decideDriverSpeech({ ...CFG, allowRiderInitiated: false }, ctx, obs),
    'driver_warned',
  );
});

test('pipeline: a real conversation — rider opens, driver answers, no alarm', () => {
  const events: MonitorEvent[] = [];
  const m = new SilenceMonitor({
    cfg: CFG, vad: new EnergyVad(), musicGate: new ClassifierMusicGate(CFG),
    verifier: new SpeakerVerifier(DRIVER), onEvent: e => events.push(e),
  });
  m.start({ rideId: 'r', startedAtMs: START, chatAllowed: false, silentMode: true, dropoff: null });
  const push = (atMs: number, who: 'driver' | 'passenger', n: number) => {
    let last: ReturnType<SilenceMonitor['pushFrame']> = null;
    for (let i = 0; i < n; i++) {
      last = m.pushFrame({
        timestampMs: atMs + i * 900, speechProb: 0.85, musicProb: 0.1,
        embedding: who === 'driver' ? DRIVER : PASSENGER,
      });
    }
    return last;
  };
  // rider says something at 2 min — then the driver answers 5s later: exempt
  push(START + 120_000, 'passenger', 2);
  assert.equal(push(START + 125_000, 'driver', 3), 'exempt_rider_initiated');
  // 60s of silence later the driver starts talking on his own → the alarm
  assert.equal(push(START + 190_000, 'driver', 3), 'driver_warned');
});

test('backend referee: rider-first exemption flows through ingest', async () => {
  let t = 0;
  const b = new MockBackend({ nowMs: () => t });
  const rider = await b.signUp({ fullName: 'Ahmed' });
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  const omar = await b.signUp({ fullName: 'Omar' });
  const app = await b.submitDriverApplication(omar.id, {
    fullName: 'Omar', carMake: 'Lexus', carModel: 'ES', carYear: 2023,
    plate: '22-1', services: ['silent'],
  });
  await b.approveDriverApplication(app);
  await b.setDriverPresence(omar.id, true, { lat: 31.9515, lng: 35.9105 });
  t = 1000;
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun', dropoff: DROPOFF,
  });
  await b.acceptOffer(omar.id, offers[0].id);
  await b.startRide(omar.id, ride.id);
  t += 120_000;
  // the driver's phone hears the rider speak (foreign voice) → reply window opens
  await b.ingestAudioEvent(omar.id, {
    rideId: ride.id, sessionId: null, atOffsetMs: 120_000, kind: 'rider_speech_ignored',
  });
  t += 10_000;
  const reply = await b.ingestAudioEvent(omar.id, {
    rideId: ride.id, sessionId: null, atOffsetMs: 130_000, kind: 'driver_speech',
    confidence: 0.85, speakerSimilarity: 0.95, windows: 3, phase: 'riding',
  });
  assert.equal(reply.verdict, 'exempt_rider_initiated');
  t += 60_000;   // window long gone — driver speaks first now
  const alarm = await b.ingestAudioEvent(omar.id, {
    rideId: ride.id, sessionId: null, atOffsetMs: 190_000, kind: 'driver_speech',
    confidence: 0.85, speakerSimilarity: 0.95, windows: 3, phase: 'riding',
  });
  assert.equal(alarm.verdict, 'driver_warned');
});

// ── security ────────────────────────────────────────────────────────

test('anti-framing: only the driver device can accuse the driver', async () => {
  let t = 0;
  const b = new MockBackend({ nowMs: () => t });
  const rider = await b.signUp({ fullName: 'Ahmed' });
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  const omar = await b.signUp({ fullName: 'Omar' });
  const app = await b.submitDriverApplication(omar.id, {
    fullName: 'Omar', carMake: 'Kia', carModel: 'K5', carYear: 2022,
    plate: '22-2', services: ['silent'],
  });
  await b.approveDriverApplication(app);
  await b.setDriverPresence(omar.id, true, { lat: 31.9515, lng: 35.9105 });
  t = 1000;
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'standard', pickup: PICKUP, pickupLabel: 'Abdoun', dropoff: DROPOFF,
  });
  await b.acceptOffer(omar.id, offers[0].id);
  await b.startRide(omar.id, ride.id);
  t += 300_000;
  // the RIDER submits a perfect-confidence "driver spoke" event → ignored
  const framed = await b.ingestAudioEvent(rider.id, {
    rideId: ride.id, sessionId: null, atOffsetMs: 300_000, kind: 'driver_speech',
    confidence: 0.99, speakerSimilarity: 0.99, windows: 10, phase: 'riding',
  });
  assert.equal(framed.verdict, 'logged');
  assert.equal((await b.violationsForRide(ride.id)).length, 0);
});

test('voice prints cannot be quietly swapped after enrollment', async () => {
  const b = new MockBackend({ nowMs: () => 0 });
  const omar = await b.signUp({ fullName: 'Omar' });
  const app = await b.submitDriverApplication(omar.id, {
    fullName: 'Omar', carMake: 'Kia', carModel: 'K5', carYear: 2022,
    plate: '22-3', services: ['silent'],
  });
  await b.approveDriverApplication(app);
  await b.enrollVoicePrint(omar.id, DRIVER, { sampleSeconds: 20, quality: 0.9, modelVersion: 'ecapa-tdnn-1.0' });
  await assert.rejects(
    b.enrollVoicePrint(omar.id, PASSENGER, { sampleSeconds: 20, quality: 0.9, modelVersion: 'ecapa-tdnn-1.0' }),
    (e: NoTalkError) => e.code === 'RE_ENROLLMENT_REQUIRES_SUPPORT',
  );
  // support-approved re-enrollment still works
  await b.enrollVoicePrint(omar.id, DRIVER, { sampleSeconds: 20, quality: 0.9, modelVersion: 'ecapa-tdnn-1.0' }, { reenroll: true });
});

test('ride-start voice check: the enrolled driver verifies, an impostor does not', () => {
  const events: MonitorEvent[] = [];
  const m = new SilenceMonitor({
    cfg: CFG, vad: new EnergyVad(), musicGate: new ClassifierMusicGate(CFG),
    verifier: new SpeakerVerifier(DRIVER), onEvent: e => events.push(e),
  });
  m.start({ rideId: 'r', startedAtMs: START, chatAllowed: false, silentMode: true, dropoff: null });
  const ok = m.verifyDriverAtStart(DRIVER, START + 5_000);
  assert.equal(ok.ok, true);
  assert.ok(ok.similarity > 0.99);
  assert.ok(events.some(e => e.kind === 'voiceprint_verified'));
  const bad = m.verifyDriverAtStart(PASSENGER, START + 10_000);
  assert.equal(bad.ok, false);
  assert.ok(events.some(e => e.kind === 'voiceprint_mismatch'));
  assert.equal(m.printVerified, false);
});

// ── international-app features ──────────────────────────────────────

test('promo codes discount the final fare; tips move real money', async () => {
  let t = 0;
  const b = new MockBackend({ nowMs: () => t });
  const rider = await b.signUp({ fullName: 'Ahmed' });
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  const omar = await b.signUp({ fullName: 'Omar' });
  const app = await b.submitDriverApplication(omar.id, {
    fullName: 'Omar', carMake: 'Kia', carModel: 'K5', carYear: 2022,
    plate: '22-4', services: ['silent'],
  });
  await b.approveDriverApplication(app);
  await b.setDriverPresence(omar.id, true, { lat: 31.9515, lng: 35.9105 });

  await assert.rejects(b.applyPromo(rider.id, 'NOPE'), (e: NoTalkError) => e.code === 'INVALID_PROMO');
  assert.equal(await b.applyPromo(rider.id, 'quiet10'), 0.10);

  t = 1000;
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'standard', pickup: PICKUP, pickupLabel: 'Abdoun', dropoff: DROPOFF,
  });
  assert.equal(ride.promoCode, 'QUIET10');
  await b.acceptOffer(omar.id, offers[0].id);
  await b.startRide(omar.id, ride.id);
  t += 900_000;
  const fare = await b.completeRide(omar.id, ride.id, { distanceM: 3000, durationS: 600, waitingS: 0 });
  assert.equal(fare.total, 2.25);                    // 2.500 floor − 10%

  await b.topupWallet(rider.id, 10, 'apple_pay');
  await b.tipDriver(rider.id, ride.id, 2);
  assert.equal((await b.wallet(rider.id)).balance, 8);
  const omarWallet = await b.wallet(omar.id);
  assert.ok(omarWallet.ledger.some(l => l.type === 'tip' && l.amount === 2));
  await assert.rejects(b.tipDriver(rider.id, ride.id, 50), (e: NoTalkError) => e.code === 'INVALID_TIP_AMOUNT');

  await b.rateRider(omar.id, ride.id, 5);
  await assert.rejects(b.rateRider(omar.id, ride.id, 9), (e: NoTalkError) => e.code === 'INVALID_RATING');
});

test('scheduled rides wait for their time, then dispatch', async () => {
  let t = 0;
  const b = new MockBackend({ nowMs: () => t });
  const rider = await b.signUp({ fullName: 'Ahmed' });
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  const omar = await b.signUp({ fullName: 'Omar' });
  const app = await b.submitDriverApplication(omar.id, {
    fullName: 'Omar', carMake: 'Kia', carModel: 'K5', carYear: 2022,
    plate: '22-5', services: ['silent'],
  });
  await b.approveDriverApplication(app);
  await b.setDriverPresence(omar.id, true, { lat: 31.9515, lng: 35.9105 });

  t = 1000;
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun',
    dropoff: DROPOFF, scheduledForMs: t + 3_600_000,        // tonight, in an hour
  });
  assert.equal(ride.status, 'scheduled');
  assert.equal(offers.length, 0);                           // nobody pinged yet
  assert.equal(await b.activateDueRides(), 0);              // not due yet

  t += 3_600_001;
  assert.equal(await b.activateDueRides(), 1);              // its time arrived
  assert.equal((await b.offersForDriver(omar.id)).length, 1);
});

test('route deviation fires one safety alert to the rider', async () => {
  let t = 0;
  const b = new MockBackend({ nowMs: () => t });
  const rider = await b.signUp({ fullName: 'Ahmed' });
  await b.verifyPhoneOtp(rider.id, '+962790000340');
  const omar = await b.signUp({ fullName: 'Omar' });
  const app = await b.submitDriverApplication(omar.id, {
    fullName: 'Omar', carMake: 'Kia', carModel: 'K5', carYear: 2022,
    plate: '22-6', services: ['silent'],
  });
  await b.approveDriverApplication(app);
  await b.setDriverPresence(omar.id, true, { lat: 31.9515, lng: 35.9105 });
  t = 1000;
  const { ride, offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'standard', pickup: PICKUP, pickupLabel: 'Abdoun', dropoff: DROPOFF,
  });
  await b.acceptOffer(omar.id, offers[0].id);
  await b.startRide(omar.id, ride.id);

  await b.reportRideLocation(omar.id, ride.id, { lat: 31.9555, lng: 35.9075 }); // on the corridor
  assert.ok(!(await b.notifications(rider.id)).some(n => n.title === 'Route deviation detected'));
  await b.reportRideLocation(omar.id, ride.id, { lat: 31.9560, lng: 35.9280 }); // ~2 km off
  const alerts = (await b.notifications(rider.id)).filter(n => n.title === 'Route deviation detected');
  assert.equal(alerts.length, 1);
  await b.reportRideLocation(omar.id, ride.id, { lat: 31.9560, lng: 35.9300 }); // still off — no spam
  assert.equal(
    (await b.notifications(rider.id)).filter(n => n.title === 'Route deviation detected').length, 1,
  );
});

test('corridor math: on-route ≈ 0, off-route measured in meters', () => {
  const mid = { lat: (PICKUP.lat + DROPOFF.lat) / 2, lng: (PICKUP.lng + DROPOFF.lng) / 2 };
  assert.ok(corridorDeviationM(PICKUP, DROPOFF, mid) < 1);
  const off = corridorDeviationM(PICKUP, DROPOFF, { lat: mid.lat, lng: mid.lng + 0.01 });
  assert.ok(off > ROUTE_DEVIATION_ALERT_M && off < 1500);
});
