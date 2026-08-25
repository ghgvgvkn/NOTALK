// THE REFEREE — pure decision logic for a driver-speech observation.
// 1:1 mirror of ingest_audio_event() in 0005_silence_monitor.sql, so the app
// can show the verdict instantly and the server independently reaches the
// same conclusion. Pure function → fully unit-tested.
//
// Founder rules encoded here:
//  · Grace periods: OFF the first minute after pickup and the last minute
//    before drop-off (phase from GPS), ON for the whole ride in between.
//  · First offense = warning to the driver. Then: check with the rider.
//  · Beyond `autoConfirmConfidence` it counts immediately.
//  · Ask-to-speak windows, emergencies and rider chat-mode always exempt.

import type { DetectorConfig } from './config.ts';
import type { RidePhase, RideStatus, Verdict } from '../domain/types.ts';

export interface DecisionContext {
  nowMs: number;
  rideStatus: RideStatus;
  rideStartedAtMs: number | null;
  phase: RidePhase;                 // pickup_grace | riding | dropoff_grace (GPS-derived)
  chatAllowed: boolean;             // night drives may allow talk
  silentMode: boolean;              // chauffeur may switch monitoring off
  lastDecisionAtMs: number | null;  // last warning/violation on this ride
  priorDecisions: number;           // warnings + violations already on this ride
  speakApprovedAtMs: number | null; // rider tapped "allow" at this time
  lastRiderSpeechAtMs: number | null; // the rider spoke — driver may answer for a window
  /** The rider's own device reported a call in progress; null = not on a call. */
  riderCallActiveUntilMs: number | null;
  emergencyActive: boolean;
}

export interface SpeechObservation {
  confidence: number;         // classifier confidence this was live speech
  speakerSimilarity: number;  // normalised score vs the enrolled driver print
  windows: number;            // consecutive positive windows
  /** Set when the windows could not carry a verdict (overlap, poor audio). */
  inconclusive?: boolean;
}

export function decideDriverSpeech(
  cfg: DetectorConfig,
  ctx: DecisionContext,
  obs: SpeechObservation,
): Verdict {
  // Only an enforced-silence, in-progress ride can produce a violation.
  if (!ctx.silentMode || ctx.chatAllowed) return 'logged';
  if (ctx.rideStatus !== 'in_progress') return 'logged';

  // Grace periods — first minute after pickup, last minute before drop-off.
  if (ctx.phase === 'pickup_grace' || ctx.phase === 'dropoff_grace') return 'exempt_grace_period';
  if (
    ctx.rideStartedAtMs != null &&
    ctx.nowMs < ctx.rideStartedAtMs + cfg.startGraceS * 1000
  ) return 'exempt_grace_period';

  // Rider-approved speaking window.
  if (
    ctx.speakApprovedAtMs != null &&
    ctx.nowMs - ctx.speakApprovedAtMs <= cfg.askToSpeakWindowS * 1000
  ) return 'exempt_speak_approved';

  // The rider is on a phone call. We stop judging for its duration plus a
  // short tail. Two reasons, and the second is the important one:
  //   1. the cabin now carries the rider's voice and a far-end voice from the
  //      earpiece, mixed with road noise — the worst case for any verifier;
  //   2. the rider is talking to SOMEONE ELSE, so nothing here should be read
  //      as an invitation to the chauffeur.
  // The rider talks freely; that was always allowed. We simply stop scoring.
  if (
    cfg.riderCallSuspends &&
    ctx.riderCallActiveUntilMs != null &&
    ctx.nowMs <= ctx.riderCallActiveUntilMs
  ) return 'exempt_rider_on_call';

  // Founder rule: the rider may open the conversation. If the RIDER spoke
  // first, the driver's answer inside the reply window is fine. If the driver
  // speaks with no recent rider speech — that's speaking FIRST → the alarm.
  if (
    cfg.allowRiderInitiated &&
    ctx.lastRiderSpeechAtMs != null &&
    ctx.nowMs - ctx.lastRiderSpeechAtMs <= cfg.riderReplyWindowS * 1000
  ) return 'exempt_rider_initiated';

  // Emergency unmute active on this ride.
  if (cfg.emergencyAutoUnmute && ctx.emergencyActive) return 'exempt_emergency';

  // The audio could not carry a verdict — overlapping voices, or a window too
  // poor to embed. We say so rather than guessing against the chauffeur.
  if (obs.inconclusive) return 'inconclusive';

  // Not confident enough that it was really the driver, really speaking.
  if (
    obs.speakerSimilarity < cfg.speakerMatchThreshold ||
    obs.windows < cfg.consecutiveWindowsRequired
  ) return 'below_threshold';

  // Cooldown after the previous decision.
  if (
    ctx.lastDecisionAtMs != null &&
    ctx.nowMs - ctx.lastDecisionAtMs < cfg.decisionCooldownS * 1000
  ) return 'cooldown';

  // First offense: warn the driver (unless it's beyond doubt).
  if (
    cfg.driverWarningFirst &&
    ctx.priorDecisions === 0 &&
    obs.confidence < cfg.autoConfirmConfidence
  ) return 'driver_warned';

  // Check with the rider — their word decides.
  if (cfg.riderConfirmationRequired && obs.confidence < cfg.autoConfirmConfidence) {
    return 'pending_rider_confirmation';
  }

  return 'auto_confirmed';
}

/** Which phase is the ride in? Time answers the start; GPS answers the end. */
export function ridePhase(args: {
  cfg: DetectorConfig;
  nowMs: number;
  rideStartedAtMs: number | null;
  currentLocation: { lat: number; lng: number } | null;
  dropoff: { lat: number; lng: number } | null;
  distanceM: (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => number;
}): RidePhase {
  const { cfg, nowMs, rideStartedAtMs, currentLocation, dropoff, distanceM } = args;
  if (rideStartedAtMs != null && nowMs < rideStartedAtMs + cfg.startGraceS * 1000) {
    return 'pickup_grace';
  }
  if (currentLocation && dropoff && distanceM(currentLocation, dropoff) <= cfg.endGraceRadiusM) {
    return 'dropoff_grace';
  }
  return 'riding';
}
