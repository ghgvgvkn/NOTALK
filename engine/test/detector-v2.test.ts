// Detector round 2: the rider may talk on the phone, and only the chauffeur's
// own voice can ever cost him anything.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DETECTOR_CONFIG as CFG } from '../src/detector/config.ts';
import { decideDriverSpeech } from '../src/detector/decision.ts';
import type { DecisionContext } from '../src/detector/decision.ts';
import { SilenceMonitor, type MonitorEvent } from '../src/detector/pipeline.ts';
import { EnergyVad } from '../src/detector/vad.ts';
import { ClassifierMusicGate } from '../src/detector/musicGate.ts';
import { SpeakerVerifier, cosineSimilarity, averageEmbedding } from '../src/detector/speaker.ts';
import { ScoreNormalizer } from '../src/detector/normalize.ts';
import { assessWindow } from '../src/detector/quality.ts';

const START = 1_000_000;

const DRIVER = [1, 0, 0, 0];
const RIDER = [0, 1, 0, 0];
/** A blend of both voices — what an overlapping window actually embeds to. */
const OVERLAP = averageEmbedding([DRIVER, RIDER]);

const baseCtx = (over: Partial<DecisionContext> = {}): DecisionContext => ({
  nowMs: START + 120_000,
  rideStatus: 'in_progress',
  rideStartedAtMs: START,
  phase: 'riding',
  chatAllowed: false,
  silentMode: true,
  lastDecisionAtMs: null,
  priorDecisions: 0,
  speakApprovedAtMs: null,
  lastRiderSpeechAtMs: null,
  riderCallActiveUntilMs: null,
  emergencyActive: false,
  ...over,
});

const speaking = { confidence: 0.85, speakerSimilarity: 0.9, windows: 3 };

function makeMonitor(events: MonitorEvent[], cfg = CFG) {
  return new SilenceMonitor({
    cfg,
    vad: new EnergyVad(),
    musicGate: new ClassifierMusicGate(cfg),
    verifier: new SpeakerVerifier(DRIVER),
    onEvent: e => events.push(e),
  });
}

/** Push n consecutive windows of somebody speaking. */
function frames(
  m: SilenceMonitor, atMs: number, n: number,
  embedding: readonly number[], speechProb = 0.85, extra: Record<string, unknown> = {},
) {
  let last: string | null = null;
  for (let i = 0; i < n; i++) {
    last = m.pushFrame({
      timestampMs: atMs + i * 850,
      speechProb, musicProb: 0, embedding, ...extra,
    }) as string | null;
  }
  return last;
}

/* ── the rider's phone call ──────────────────────────────────────────────── */

test('rider on a phone call: the ride stops being judged at all', () => {
  assert.equal(
    decideDriverSpeech(CFG, baseCtx({ riderCallActiveUntilMs: START + 200_000 }), speaking),
    'exempt_rider_on_call',
  );
  // and it ends when the call's tail ends
  assert.equal(
    decideDriverSpeech(CFG, baseCtx({ riderCallActiveUntilMs: START + 100_000 }), speaking),
    'driver_warned',
  );
});

test('THE BUG: a rider on the phone must not hand the chauffeur a free pass', () => {
  // Before this fix, ANY non-driver speech set lastRiderSpeechAtMs — including
  // the rider's half of a phone call. The chauffeur then inherited a rolling
  // 30-second "the rider spoke first" exemption for the whole call and could
  // talk the entire way. The rider is talking to someone else; that is not an
  // invitation, and the reply window must stay shut.
  const events: MonitorEvent[] = [];
  const m = makeMonitor(events);
  m.start({ rideId: 'r1', startedAtMs: START, chatAllowed: false, silentMode: true, dropoff: null });

  m.setRiderOnCall(true, START + 100_000);
  frames(m, START + 101_000, 3, RIDER);            // the rider, on the call
  m.setRiderOnCall(false, START + 102_000);

  // Well past the call tail, the chauffeur starts talking with no invitation.
  const verdict = frames(m, START + 140_000, 3, DRIVER);
  assert.equal(verdict, 'driver_warned',
    'the rider talking on the phone must not open the chauffeur reply window');
});

test('the rider speaking TO the chauffeur still opens his reply window', () => {
  const events: MonitorEvent[] = [];
  const m = makeMonitor(events);
  m.start({ rideId: 'r1', startedAtMs: START, chatAllowed: false, silentMode: true, dropoff: null });

  frames(m, START + 120_000, 3, RIDER);            // rider speaks, no call
  const verdict = frames(m, START + 130_000, 3, DRIVER);
  assert.equal(verdict, 'exempt_rider_initiated');
});

test('while the call is live the chauffeur is not judged either', () => {
  const events: MonitorEvent[] = [];
  const m = makeMonitor(events);
  m.start({ rideId: 'r1', startedAtMs: START, chatAllowed: false, silentMode: true, dropoff: null });
  m.setRiderOnCall(true, START + 100_000);
  const verdict = frames(m, START + 110_000, 3, DRIVER);
  assert.equal(verdict, 'exempt_rider_on_call');
  assert.ok(events.some(e => e.kind === 'rider_call_started'));
});

/* ── ambiguity never accuses ─────────────────────────────────────────────── */

test('two voices at once is inconclusive, never a violation', () => {
  const events: MonitorEvent[] = [];
  const m = makeMonitor(events);
  m.start({ rideId: 'r1', startedAtMs: START, chatAllowed: false, silentMode: true, dropoff: null });
  const verdict = frames(m, START + 120_000, 3, DRIVER, 0.9, { overlapProb: 0.8 });
  assert.equal(verdict, 'inconclusive');
  assert.ok(events.some(e => e.kind === 'overlap_ignored'));
});

test('an embedding blended between two people lands in the inconclusive band', () => {
  const v = new SpeakerVerifier(DRIVER);
  assert.equal(v.verify(DRIVER, 0.68, 0.06).decision, 'target');
  assert.equal(v.verify(RIDER, 0.68, 0.06).decision, 'nontarget');
  // the blend scores ~0.707 — inside a band wide enough to cover it
  assert.equal(v.verify(OVERLAP, 0.68, 0.15).decision, 'inconclusive');
});

test('unusable audio is dropped, and unknown quality is not treated as bad', () => {
  const limits = { minWindowMs: 700, minSnrDb: 6, maxClippedFraction: 0.02 };
  assert.equal(assessWindow({ durationMs: 300 }, limits).usable, false);
  assert.equal(assessWindow({ durationMs: 900, snrDb: 2 }, limits).usable, false);
  assert.equal(assessWindow({ durationMs: 900, clippedFraction: 0.4 }, limits).usable, false);

  const unknown = assessWindow({ durationMs: 900 }, limits);
  assert.equal(unknown.usable, true);
  assert.equal(unknown.measured, false);
  assert.equal(unknown.score, 1, 'an adapter that cannot measure SNR is not punished');

  const good = assessWindow({ durationMs: 900, snrDb: 20 }, limits);
  assert.ok(good.score > 0.9 && good.measured);
});

test('measured-poor audio can warn but never auto-confirms', () => {
  const events: MonitorEvent[] = [];
  const m = makeMonitor(events);
  m.start({ rideId: 'r1', startedAtMs: START, chatAllowed: false, silentMode: true, dropoff: null });
  // beyond-doubt speech probability, but barely above the SNR floor
  const verdict = frames(m, START + 120_000, 3, DRIVER, 0.99, { snrDb: 6.5 });
  assert.notEqual(verdict, 'auto_confirmed');
});

/* ── score normalisation ─────────────────────────────────────────────────── */

test('AS-Norm keeps one threshold meaningful as conditions change', () => {
  // A cohort of other people's voices — none of them the chauffeur, or he
  // would be normalising against himself.
  const cohort = [
    [0.1, 0.9, 0.2, 0], [0.05, 0.8, 0.4, 0.1], [0.2, 0.7, 0.3, 0.2],
    [0.1, 0.6, 0.6, 0], [0.3, 0.7, 0.1, 0.3], [0.15, 0.85, 0.1, 0.1],
  ];
  const norm = new ScoreNormalizer(cohort, 3);
  const v = new SpeakerVerifier(DRIVER, norm);

  // A channel — road noise, a phone in a different pocket — adds a component
  // shared by everything it touches, which lifts every cosine at once.
  const shift = (x: readonly number[]) => x.map((n, i) => n + [0.55, 0.15, 0.05, 0][i]);
  const targetClean = [0.9, 0.25, 0.1, 0];
  const impostorClean = [0.15, 0.9, 0.2, 0];
  const targetShifted = shift(targetClean);
  const impostorShifted = shift(impostorClean);

  // RAW: the shift barely moves the chauffeur but hauls the impostor upward,
  // so the margin a fixed threshold depends on collapses.
  const rawMarginClean = cosineSimilarity(DRIVER, targetClean) - cosineSimilarity(DRIVER, impostorClean);
  const rawMarginShifted = cosineSimilarity(DRIVER, targetShifted) - cosineSimilarity(DRIVER, impostorShifted);
  assert.ok(
    rawMarginShifted < rawMarginClean * 0.6,
    'raw cosine loses most of its margin under a channel shift — this is the problem',
  );

  // NORMALISED: the chauffeur's score is stable, and the separation survives.
  const nTargetClean = v.score(targetClean);
  const nTargetShifted = v.score(targetShifted);
  assert.ok(
    Math.abs(nTargetShifted - nTargetClean) < 0.5,
    'the chauffeur should score the same in both conditions',
  );
  assert.ok(
    (nTargetShifted - v.score(impostorShifted)) >= (nTargetClean - v.score(impostorClean)),
    'and the gap to an impostor must not shrink when conditions get worse',
  );
});

test('a normaliser with no cohort degrades to the raw score instead of failing', () => {
  const v = new SpeakerVerifier(DRIVER, new ScoreNormalizer([], 30));
  assert.equal(v.score(DRIVER), cosineSimilarity(DRIVER, DRIVER));
});

/* ── bounded print adaptation ────────────────────────────────────────────── */

test('the print adapts to the car, but can never be walked onto someone else', () => {
  const v = new SpeakerVerifier(DRIVER);
  // in-car windows that are still clearly him
  const inCar = [[0.97, 0.1, 0.05, 0], [0.95, 0.15, 0.05, 0.05]];
  assert.equal(v.adapt(inCar, 0.12), true);
  assert.ok(v.driftFromAnchor > 0, 'the print moved');
  assert.ok(v.driftFromAnchor <= 0.12, 'but stayed inside the leash');

  // a hijack attempt: feed someone else's voice
  const before = v.driftFromAnchor;
  assert.equal(v.adapt([RIDER, RIDER, RIDER, RIDER], 0.12), false);
  assert.equal(v.driftFromAnchor, before, 'a refused adaptation changes nothing');
});

/* ── personal VAD path ───────────────────────────────────────────────────── */

test('a speaker-conditioned VAD replaces stage A+C when the adapter supplies it', () => {
  const cfg = { ...CFG, personalVadEnabled: true };
  const events: MonitorEvent[] = [];
  const m = makeMonitor(events, cfg);
  m.start({ rideId: 'r1', startedAtMs: START, chatAllowed: false, silentMode: true, dropoff: null });

  // target speech, confidently → the chauffeur spoke
  let last: string | null = null;
  for (let i = 0; i < 3; i++) {
    last = m.pushFrame({
      timestampMs: START + 120_000 + i * 850,
      speechProb: 0.9, musicProb: 0, targetSpeechProb: 0.95, nonTargetSpeechProb: 0.02,
    }) as string | null;
  }
  assert.equal(last, 'driver_warned');

  // both classes hot at once = it heard two people → refuse to judge
  const m2 = makeMonitor([], cfg);
  m2.start({ rideId: 'r2', startedAtMs: START, chatAllowed: false, silentMode: true, dropoff: null });
  const verdict = m2.pushFrame({
    timestampMs: START + 120_000,
    speechProb: 0.9, musicProb: 0, targetSpeechProb: 0.95, nonTargetSpeechProb: 0.93,
  });
  assert.equal(verdict, 'inconclusive');
});
