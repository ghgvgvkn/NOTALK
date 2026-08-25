import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DETECTOR_CONFIG as CFG } from '../src/detector/config.ts';
import { ClassifierMusicGate } from '../src/detector/musicGate.ts';
import { SilenceMonitor, type MonitorEvent } from '../src/detector/pipeline.ts';
import { SpeakerVerifier } from '../src/detector/speaker.ts';
import { EnergyVad } from '../src/detector/vad.ts';
import { EventReporter, type OutboundEvent } from '../src/detector/reporter.ts';

const DRIVER = [1, 0];
const PASSENGER = [0, 1];
const START = 1_000_000;

function makeMonitor(events: MonitorEvent[]) {
  const m = new SilenceMonitor({
    cfg: CFG,
    vad: new EnergyVad(),
    musicGate: new ClassifierMusicGate(CFG),
    verifier: new SpeakerVerifier(DRIVER),
    onEvent: e => events.push(e),
  });
  m.start({ rideId: 'ride_1', startedAtMs: START, chatAllowed: false, silentMode: true, dropoff: null });
  return m;
}

function frames(
  m: SilenceMonitor, atMs: number, n: number,
  kind: 'driver' | 'passenger' | 'music' | 'silence', conf = 0.85,
) {
  let last: ReturnType<SilenceMonitor['pushFrame']> = null;
  for (let i = 0; i < n; i++) {
    last = m.pushFrame({
      timestampMs: atMs + i * 900,
      speechProb: kind === 'silence' ? 0.05 : conf,
      musicProb: kind === 'music' ? 0.9 : 0.1,
      embedding: kind === 'driver' ? DRIVER : kind === 'passenger' ? PASSENGER : undefined,
    });
  }
  return last;
}

test('three consecutive driver windows trigger a decision; silence resets', () => {
  const events: MonitorEvent[] = [];
  const m = makeMonitor(events);
  // 2 windows, then silence, then 2 windows → never reaches 3 consecutive
  frames(m, START + 120_000, 2, 'driver');
  frames(m, START + 122_000, 1, 'silence');
  frames(m, START + 123_000, 2, 'driver');
  assert.equal(events.filter(e => e.kind === 'driver_speech').length, 0);
  // 3 consecutive → decision (past the grace minute, first offense → warning)
  const verdict = frames(m, START + 130_000, 3, 'driver');
  assert.equal(verdict, 'driver_warned');
  const ds = events.filter(e => e.kind === 'driver_speech');
  assert.equal(ds.length, 1);
  assert.equal(ds[0].windows, 3);
  assert.ok((ds[0].speakerSimilarity as number) > 0.9);
});

test('song lyrics are suppressed by the music gate', () => {
  const events: MonitorEvent[] = [];
  const m = makeMonitor(events);
  frames(m, START + 120_000, 5, 'music');
  assert.equal(events.filter(e => e.kind === 'driver_speech').length, 0);
  assert.equal(events.filter(e => e.kind === 'music_vocals').length, 1); // logged once per run
});

test("a passenger's voice — e.g. a phone call — never accuses the driver", () => {
  const events: MonitorEvent[] = [];
  const m = makeMonitor(events);
  frames(m, START + 120_000, 6, 'passenger');
  assert.equal(events.filter(e => e.kind === 'driver_speech').length, 0);
  assert.equal(events.filter(e => e.kind === 'rider_speech_ignored').length, 1);
});

test('grace minute exempts, cooldown throttles, second offense escalates', () => {
  const events: MonitorEvent[] = [];
  const m = makeMonitor(events);
  // inside the first minute
  assert.equal(frames(m, START + 10_000, 3, 'driver'), 'exempt_grace_period');
  // first real offense → warning
  assert.equal(frames(m, START + 120_000, 3, 'driver'), 'driver_warned');
  // 5s later → cooldown
  assert.equal(frames(m, START + 125_000, 3, 'driver'), 'cooldown');
  // 30s later → escalates to the rider
  assert.equal(frames(m, START + 150_000, 3, 'driver'), 'pending_rider_confirmation');
});

test('beyond-doubt confidence auto-confirms', () => {
  const events: MonitorEvent[] = [];
  const m = makeMonitor(events);
  assert.equal(frames(m, START + 120_000, 3, 'driver', 0.95), 'auto_confirmed');
});

test('reporter batches, survives failure, never drops decisions', async () => {
  const r = new EventReporter(4);
  const mk = (verdict: OutboundEvent['verdict'], i: number): OutboundEvent => ({
    rideId: 'ride_1', sessionId: null, phase: 'riding', device: 'driver',
    kind: 'driver_speech', atOffsetMs: i, confidence: 0.8, speakerSimilarity: 0.9,
    windows: 3, verdict,
  });
  r.add(mk('driver_warned', 1));
  for (let i = 2; i <= 8; i++) r.add(mk('below_threshold', i));
  assert.ok(r.pending <= 4);
  // the decision event survived the overflow
  let sent: OutboundEvent[] = [];
  const ok = await r.flush(async b => { sent = b; });
  assert.equal(ok, true);
  assert.ok(sent.some(e => e.verdict === 'driver_warned'));
  // failed flush keeps the batch queued
  r.add(mk('auto_confirmed', 9));
  const fail = await r.flush(async () => { throw new Error('offline'); });
  assert.equal(fail, false);
  assert.equal(r.pending, 1);
  assert.equal(r.failures, 1);
});
