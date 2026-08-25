import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DETECTOR_CONFIG as CFG } from '../src/detector/config.ts';
import { decideDriverSpeech, ridePhase } from '../src/detector/decision.ts';
import type { DecisionContext, SpeechObservation } from '../src/detector/decision.ts';
import { haversineM } from '../src/domain/util.ts';

const START = 1_000_000;
const baseCtx = (over: Partial<DecisionContext> = {}): DecisionContext => ({
  nowMs: START + 120_000,            // 2 min into the ride — past the start grace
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
const strongObs = (over: Partial<SpeechObservation> = {}): SpeechObservation => ({
  confidence: 0.85, speakerSimilarity: 0.9, windows: 3, ...over,
});

test('chat-allowed and non-silent rides only log', () => {
  assert.equal(decideDriverSpeech(CFG, baseCtx({ chatAllowed: true }), strongObs()), 'logged');
  assert.equal(decideDriverSpeech(CFG, baseCtx({ silentMode: false }), strongObs()), 'logged');
  assert.equal(decideDriverSpeech(CFG, baseCtx({ rideStatus: 'accepted' }), strongObs()), 'logged');
});

test('grace periods: first minute after pickup, drop-off approach', () => {
  assert.equal(
    decideDriverSpeech(CFG, baseCtx({ nowMs: START + 30_000 }), strongObs()),
    'exempt_grace_period',
  );
  assert.equal(
    decideDriverSpeech(CFG, baseCtx({ phase: 'pickup_grace' }), strongObs()),
    'exempt_grace_period',
  );
  assert.equal(
    decideDriverSpeech(CFG, baseCtx({ phase: 'dropoff_grace' }), strongObs()),
    'exempt_grace_period',
  );
});

test('rider-approved speaking window and emergencies exempt', () => {
  assert.equal(
    decideDriverSpeech(CFG, baseCtx({ speakApprovedAtMs: START + 60_000 }), strongObs()),
    'exempt_speak_approved',
  );
  // window expired (>120s ago) → no exemption, falls through to warning
  assert.equal(
    decideDriverSpeech(CFG, baseCtx({ nowMs: START + 300_000, speakApprovedAtMs: START + 60_000 }), strongObs()),
    'driver_warned',
  );
  assert.equal(
    decideDriverSpeech(CFG, baseCtx({ emergencyActive: true }), strongObs()),
    'exempt_emergency',
  );
});

test('below-threshold observations never accuse', () => {
  assert.equal(
    decideDriverSpeech(CFG, baseCtx(), strongObs({ speakerSimilarity: 0.5 })),
    'below_threshold',
  );
  assert.equal(
    decideDriverSpeech(CFG, baseCtx(), strongObs({ windows: 2 })),
    'below_threshold',
  );
});

test('warning first, rider confirmation second, cooldown between', () => {
  assert.equal(decideDriverSpeech(CFG, baseCtx(), strongObs()), 'driver_warned');
  assert.equal(
    decideDriverSpeech(CFG, baseCtx({ priorDecisions: 1, lastDecisionAtMs: START + 110_000 }), strongObs()),
    'cooldown',
  );
  assert.equal(
    decideDriverSpeech(CFG, baseCtx({ priorDecisions: 1, lastDecisionAtMs: START + 80_000 }), strongObs()),
    'pending_rider_confirmation',
  );
});

test('beyond doubt auto-confirms — even on the first offense', () => {
  assert.equal(
    decideDriverSpeech(CFG, baseCtx(), strongObs({ confidence: 0.95 })),
    'auto_confirmed',
  );
});

test('ridePhase: time answers the start, GPS answers the end', () => {
  const dropoff = { lat: 31.962, lng: 35.905 };
  const args = {
    cfg: CFG, rideStartedAtMs: START, distanceM: haversineM, dropoff,
    currentLocation: { lat: 31.951, lng: 35.910 }, nowMs: START + 120_000,
  };
  assert.equal(ridePhase({ ...args, nowMs: START + 10_000 }), 'pickup_grace');
  assert.equal(ridePhase(args), 'riding');
  assert.equal(
    ridePhase({ ...args, currentLocation: { lat: 31.9621, lng: 35.9051 } }),
    'dropoff_grace',
  );
});
