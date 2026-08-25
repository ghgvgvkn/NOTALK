// End-to-end simulation — the whole product in one script, no Supabase needed.
// Run:  node src/sim/simulate.ts

import { MockBackend } from '../api/mock.ts';
import { DEFAULT_DETECTOR_CONFIG } from '../detector/config.ts';
import { ClassifierMusicGate } from '../detector/musicGate.ts';
import { SilenceMonitor } from '../detector/pipeline.ts';
import { SpeakerVerifier } from '../detector/speaker.ts';
import { EnergyVad } from '../detector/vad.ts';

let t = 0;
const backend = new MockBackend({ nowMs: () => t });
const log = (s: string) => console.log(s);

const DRIVER_PRINT = [1, 0];
const PASSENGER_VOICE = [0, 1];

log('— no.talk engine simulation —\n');

// riders & drivers
const rider = await backend.signUp({ fullName: 'Ahmed', email: 'ahmed@example.com' });
try {
  await backend.requestRide(rider.id, {
    mode: 'silent', tier: 'premium',
    pickup: { lat: 31.951, lng: 35.910 }, pickupLabel: 'Abdoun Circle',
    dropoff: { lat: 31.962, lng: 35.905 }, dropoffLabel: 'The Boulevard',
  });
} catch (e) {
  log(`✓ ride refused before OTP: ${(e as Error).message}`);
}
await backend.verifyPhoneOtp(rider.id, '+962790000340');

const omar = await backend.signUp({ fullName: 'Omar K.' });
const appId = await backend.submitDriverApplication(omar.id, {
  fullName: 'Omar K.', carMake: 'Lexus', carModel: 'ES', carYear: 2023,
  plate: '22-41368', services: ['silent', 'night_drive'],
});
await backend.bookApprovalMeeting(appId, t + 86_400_000, 'in_person');
await backend.approveDriverApplication(appId);
await backend.enrollVoicePrint(omar.id, DRIVER_PRINT, { sampleSeconds: 20, quality: 0.94, modelVersion: 'ecapa-tdnn-1.0' });
await backend.setDriverPresence(omar.id, true, { lat: 31.952, lng: 35.912 });
log(`✓ Omar approved (role: ${(await backend.getProfile(omar.id)).role}), online near Abdoun`);

// request + dispatch + accept
t += 1000;
const { ride, offers } = await backend.requestRide(rider.id, {
  mode: 'silent', tier: 'extra_premium',
  pickup: { lat: 31.951, lng: 35.910 }, pickupLabel: 'Abdoun Circle',
  dropoff: { lat: 31.962, lng: 35.905 }, dropoffLabel: 'The Boulevard, Abdali',
  playlistUrl: 'https://open.spotify.com/playlist/midnight-in-amman',
  estDistanceM: 7200, estDurationS: 1080,
});
log(`✓ ride requested — quoted ${ride.quote?.total} JOD, ${offers.length} offer(s) to nearby silent drivers`);
t += 2000;
await backend.acceptOffer(omar.id, offers[0].id);
t += 60_000;
await backend.markArrived(omar.id, ride.id);
t += 30_000;
const started = await backend.startRide(omar.id, ride.id);
log(`✓ Omar accepted, arrived, ride started (status: ${started.status})`);

// the silence monitor on the driver phone
const events: string[] = [];
const monitor = new SilenceMonitor({
  cfg: DEFAULT_DETECTOR_CONFIG,
  vad: new EnergyVad(),
  musicGate: new ClassifierMusicGate(DEFAULT_DETECTOR_CONFIG),
  verifier: new SpeakerVerifier(DRIVER_PRINT),
  onEvent: e => { if (e.kind !== 'monitor_started') events.push(`${e.kind} → ${e.verdict}`); },
});
monitor.start({
  rideId: ride.id, startedAtMs: started.startedAtMs as number,
  chatAllowed: false, silentMode: true, dropoff: ride.dropoff,
});
monitor.setPlaylistPlaying(true);

const base = started.startedAtMs as number;
const push = (atMs: number, kind: 'silence' | 'music' | 'passenger' | 'driver', n = 1) => {
  for (let i = 0; i < n; i++) {
    monitor.pushFrame({
      timestampMs: atMs + i * 900,
      speechProb: kind === 'silence' ? 0.05 : 0.9,
      musicProb: kind === 'music' ? 0.9 : 0.1,
      embedding: kind === 'driver' ? DRIVER_PRINT : kind === 'passenger' ? PASSENGER_VOICE : undefined,
    });
  }
};

push(base + 5_000, 'silence', 5);            // quiet cabin
push(base + 20_000, 'driver', 3);            // Omar mumbles in the pickup grace minute
push(base + 90_000, 'music', 4);             // the playlist sings — filtered
push(base + 120_000, 'passenger', 3);        // Ahmed takes a phone call — ignored
push(base + 150_000, 'driver', 3);           // Omar speaks → warning
push(base + 200_000, 'driver', 3);           // Omar speaks again → rider is asked

for (const e of events) log(`  monitor: ${e}`);

// mirror the two decisions to the backend referee
t = base + 150_000;
await backend.ingestAudioEvent(omar.id, {
  rideId: ride.id, sessionId: null, atOffsetMs: 150_000, kind: 'driver_speech',
  confidence: 0.85, speakerSimilarity: 0.95, windows: 3, phase: 'riding',
});
t = base + 200_000;
const second = await backend.ingestAudioEvent(omar.id, {
  rideId: ride.id, sessionId: null, atOffsetMs: 200_000, kind: 'driver_speech',
  confidence: 0.85, speakerSimilarity: 0.95, windows: 3, phase: 'riding',
});
log(`✓ backend referee verdicts: warning first, then ${second.verdict}`);
const pending = (await backend.violationsForRide(ride.id)).find(v => v.status === 'pending_rider_confirmation');
await backend.respondViolation(rider.id, (pending as { id: string }).id, true);
log('✓ Ahmed confirmed: "yes, he spoke" — bonus forfeited');

// complete + money
t = base + 24 * 60_000;
const fare = await backend.completeRide(omar.id, ride.id, { distanceM: 7200, durationS: 1080, waitingS: 480 });
log(`✓ ride complete — total ${fare.total} JOD (base ${fare.base} + distance ${fare.distance} + time ${fare.time} + waiting ${fare.waiting} + playlist ${fare.music})`);
const wallet = await backend.wallet(omar.id);
log(`✓ Omar's wallet: ${wallet.balance} JOD — ${wallet.ledger.map(l => `${l.type} ${l.amount}`).join(' · ')}`);
log(`  (no silence bonus this ride — the violation cost it)`);

log('\n— simulation complete —');
