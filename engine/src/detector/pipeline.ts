// The SILENCE MONITOR — wires the three stages into a live pipeline.
//
//   mic frames → [A] VAD → [B] music/lyrics gate → [C] driver voice-print match
//              → consecutive-window streak → THE REFEREE (decision.ts) → events
//
// One pushFrame() call = one analysis window (adapters chunk mic audio into
// ~850ms windows; ~3 consecutive positive windows ≈ the 2.5s speakerWindowMs).
// No audio is ever stored — frames go in, only events come out.

import type { DetectorConfig } from './config.ts';
import type { AudioEventKind, LatLng, RideStatus, Verdict } from '../domain/types.ts';
import type { VadEngine } from './vad.ts';
import type { MusicGate } from './musicGate.ts';
import { SpeakerVerifier, type Embedding } from './speaker.ts';
import { assessWindow } from './quality.ts';
import { decideDriverSpeech, ridePhase } from './decision.ts';
import { haversineM } from '../domain/util.ts';

export interface MonitorFrame {
  timestampMs: number;
  pcm?: Float32Array;
  rms?: number;
  speechProb?: number;     // native VAD output, if it ran on-device
  musicProb?: number;      // native classifier output
  singingProb?: number;
  embedding?: Embedding;   // native speaker-embedder output for this window
  /** P(two or more people talking at once) from an overlap detector. */
  overlapProb?: number;
  /** Window quality, measured by the capture adapter. */
  durationMs?: number;
  snrDb?: number;
  clippedFraction?: number;
  /**
   * Speaker-conditioned VAD ("personal VAD"): one model, three classes per
   * frame — non-speech, TARGET speech, non-target speech. When the adapter
   * supplies these, they replace stages A and C, which is both cheaper and
   * more accurate than running a VAD and a verifier separately.
   */
  targetSpeechProb?: number;
  nonTargetSpeechProb?: number;
}

export interface MonitorEvent {
  kind: AudioEventKind;
  atOffsetMs: number;
  confidence: number | null;
  speakerSimilarity: number | null;
  windows: number;
  verdict: Verdict;
}

export interface MonitorRide {
  rideId: string;
  startedAtMs: number;
  chatAllowed: boolean;
  silentMode: boolean;
  dropoff: LatLng | null;
}

export class SilenceMonitor {
  private readonly cfg: DetectorConfig;
  private readonly vad: VadEngine;
  private readonly musicGate: MusicGate;
  private readonly verifier: SpeakerVerifier;
  private readonly onEvent: (e: MonitorEvent) => void;

  private ride: MonitorRide | null = null;
  private rideStatus: RideStatus = 'in_progress';
  private location: LatLng | null = null;
  private playlistPlaying = false;
  private speakApprovedAtMs: number | null = null;
  private emergencyActive = false;

  private streak = 0;
  private streakSimSum = 0;
  private streakConfSum = 0;
  private lastFrameAtMs: number | null = null;
  private lastDecisionAtMs: number | null = null;
  private lastRiderSpeechAtMs: number | null = null;
  private riderCallActiveUntilMs: number | null = null;
  private riderOnCall = false;
  private adaptationPool: Embedding[] = [];
  private printVerifiedAtStart: boolean | null = null;
  private priorDecisions = 0;
  private inMusicRun = false;
  private inForeignSpeechRun = false;
  private framesProcessed = 0;

  constructor(deps: {
    cfg: DetectorConfig;
    vad: VadEngine;
    musicGate: MusicGate;
    verifier: SpeakerVerifier;
    onEvent: (e: MonitorEvent) => void;
  }) {
    this.cfg = deps.cfg;
    this.vad = deps.vad;
    this.musicGate = deps.musicGate;
    this.verifier = deps.verifier;
    this.onEvent = deps.onEvent;
  }

  start(ride: MonitorRide): void {
    this.ride = ride;
    this.emit('monitor_started', ride.startedAtMs, null, null, 0, 'logged');
  }

  stop(nowMs: number): void {
    this.emit('monitor_ended', nowMs, null, null, 0, 'logged');
    this.ride = null;
  }

  setLocation(loc: LatLng): void { this.location = loc; }

  /**
   * The rider picked up / hung up the phone. Their OWN device reports this
   * (CallKit on iOS, TelephonyManager on Android) — we never infer it from
   * audio, because inferring it would mean listening for who is talking, which
   * is the thing we promised not to do.
   *
   * While a call is live the monitor keeps running but stops judging: the rider
   * is free to talk, and nothing they say to the person on the line opens the
   * chauffeur's reply window.
   */
  setRiderOnCall(on: boolean, nowMs: number): void {
    if (on === this.riderOnCall) return;
    this.riderOnCall = on;
    if (on) {
      this.riderCallActiveUntilMs = Number.POSITIVE_INFINITY;
      this.resetRuns();
      this.emit('rider_call_started', nowMs, null, null, 0, 'exempt_rider_on_call');
    } else {
      // A tail, because the last sentence of a call often lands after hang-up.
      this.riderCallActiveUntilMs = nowMs + this.cfg.riderCallTailS * 1000;
      this.emit('rider_call_ended', nowMs, null, null, 0, 'exempt_rider_on_call');
    }
  }

  get riderCallActive(): boolean {
    if (this.riderOnCall) return true;
    return this.riderCallActiveUntilMs != null &&
      (this.lastFrameAtMs ?? 0) <= this.riderCallActiveUntilMs;
  }
  setPlaylistPlaying(on: boolean): void { this.playlistPlaying = on; }
  setRideStatus(s: RideStatus): void { this.rideStatus = s; }
  markSpeakApproved(nowMs: number): void { this.speakApprovedAtMs = nowMs; }
  markEmergency(): void { this.emergencyActive = true; }

  /**
   * Ride-start voice check ("we know this is HIS voice"): the driver's first
   * words in the pickup grace minute are embedded and compared against the
   * enrolled print. Emits voiceprint_verified / voiceprint_mismatch.
   */
  verifyDriverAtStart(embedding: Embedding, atMs: number): { ok: boolean; similarity: number } {
    if (!this.cfg.verifyPrintAtStart || !this.ride) {
      return { ok: true, similarity: 1 };
    }
    const similarity = this.verifier.similarity(embedding);
    const ok = similarity >= this.cfg.speakerMatchThreshold;
    this.printVerifiedAtStart = ok;
    this.emit(ok ? 'voiceprint_verified' : 'voiceprint_mismatch',
      atMs, null, similarity, 1, 'logged');
    return { ok, similarity };
  }

  get printVerified(): boolean | null { return this.printVerifiedAtStart; }
  get stats(): { framesProcessed: number; priorDecisions: number } {
    return { framesProcessed: this.framesProcessed, priorDecisions: this.priorDecisions };
  }

  pushFrame(frame: MonitorFrame): Verdict | null {
    if (!this.ride) return null;
    this.framesProcessed += 1;

    // "Consecutive" means consecutive in time: a gap longer than one analysis
    // window breaks the streak — no stitching separate utterances together.
    if (
      this.lastFrameAtMs != null &&
      frame.timestampMs - this.lastFrameAtMs > this.cfg.speakerWindowMs
    ) this.resetRuns();
    this.lastFrameAtMs = frame.timestampMs;

    // [A] anyone speaking?
    const speechProb = this.vad.speechProb(frame);
    if (speechProb < this.cfg.vadSensitivity) {
      this.resetRuns();
      return null;
    }

    // [B] just the song?
    const suppressed = this.musicGate.suppress(
      { musicProb: frame.musicProb, singingProb: frame.singingProb },
      this.playlistPlaying,
    );
    if (suppressed) {
      if (!this.inMusicRun) {
        this.inMusicRun = true;
        this.emit('music_vocals', frame.timestampMs, speechProb, null, 1, 'logged');
      }
      this.resetStreak();
      return null;
    }
    this.inMusicRun = false;

    // [B2] two people at once? A window with overlapping voices produces an
    // embedding that sits between both speakers, which is exactly the input
    // that turns "someone spoke" into "the chauffeur spoke". Refuse to judge it.
    if ((frame.overlapProb ?? 0) >= this.cfg.overlapProbThreshold) {
      this.emit('overlap_ignored', frame.timestampMs, speechProb, null, 1, 'inconclusive');
      this.resetStreak();
      return 'inconclusive';
    }

    // [B3] can this window carry a verdict at all? A clipped or buried window
    // embeds to noise, and noise must never accuse anyone.
    const quality = assessWindow(
      {
        durationMs: frame.durationMs ?? this.cfg.speakerWindowMs,
        snrDb: frame.snrDb,
        clippedFraction: frame.clippedFraction,
      },
      {
        minWindowMs: this.cfg.minWindowMs,
        minSnrDb: this.cfg.minSnrDb,
        maxClippedFraction: this.cfg.maxClippedFraction,
      },
    );
    if (!quality.usable) {
      this.emit('low_quality_ignored', frame.timestampMs, speechProb, null, 1, 'inconclusive');
      this.resetStreak();
      return 'inconclusive';
    }

    // [C] is it THE chauffeur?
    //
    // Preferred path: a speaker-conditioned VAD already answered this, giving
    // P(target speech) directly. Otherwise fall back to embed-then-compare.
    let sim: number;
    let isTarget: boolean;
    let isInconclusive = false;

    if (this.cfg.personalVadEnabled && frame.targetSpeechProb != null) {
      sim = frame.targetSpeechProb;
      isTarget = frame.targetSpeechProb >= this.cfg.personalVadTargetThreshold;
      const nonTarget = frame.nonTargetSpeechProb ?? 0;
      // Both classes confident at once means the model heard both people.
      isInconclusive = isTarget && nonTarget >= this.cfg.personalVadTargetThreshold;
    } else {
      if (!frame.embedding) { this.resetStreak(); return null; }
      const result = this.verifier.verify(
        frame.embedding, this.cfg.speakerMatchThreshold, this.cfg.inconclusiveMargin,
      );
      sim = result.normalized;
      isTarget = result.decision === 'target';
      isInconclusive = result.decision === 'inconclusive';
    }

    if (isInconclusive) {
      this.emit('overlap_ignored', frame.timestampMs, speechProb, sim, 1, 'inconclusive');
      this.resetStreak();
      return 'inconclusive';
    }

    if (!isTarget) {
      // Someone is talking — but not the chauffeur. The rider, or the voice
      // coming out of the rider's phone.
      //
      // It only opens the chauffeur's reply window if the rider is speaking to
      // HIM. On a phone call they are speaking to someone else, and treating
      // that as an invitation would hand the chauffeur a free pass to talk for
      // the whole call — the exact opposite of the rule.
      const onCall = this.riderCallActive;
      if (!onCall || this.cfg.riderCallOpensReplyWindow) {
        this.lastRiderSpeechAtMs = frame.timestampMs;
      }
      if (this.cfg.ignorePassengerSpeech) {
        if (!this.inForeignSpeechRun) {
          this.inForeignSpeechRun = true;
          this.emit('rider_speech_ignored', frame.timestampMs, speechProb, sim, 1, 'logged');
        }
      }
      this.resetStreak();
      return null;
    }
    this.inForeignSpeechRun = false;

    // A window that matched the chauffeur cleanly, in the car, is worth keeping
    // to adapt the print toward in-car acoustics later.
    if (this.cfg.printAdaptation && frame.embedding && quality.measured && quality.score >= 0.8) {
      this.adaptationPool.push(frame.embedding);
    }

    // streak of chauffeur-positive windows
    this.streak += 1;
    this.streakSimSum += sim;
    // Audio we measured and found poor drags confidence down, so it can never
    // reach auto-confirm. Unmeasured quality scores 1 and changes nothing.
    this.streakConfSum += speechProb * quality.score;
    if (this.streak < this.cfg.consecutiveWindowsRequired) return null;

    const obs = {
      confidence: this.streakConfSum / this.streak,
      speakerSimilarity: this.streakSimSum / this.streak,
      windows: this.streak,
    };
    const phase = ridePhase({
      cfg: this.cfg,
      nowMs: frame.timestampMs,
      rideStartedAtMs: this.ride.startedAtMs,
      currentLocation: this.location,
      dropoff: this.ride.dropoff,
      distanceM: haversineM,
    });
    const verdict = decideDriverSpeech(this.cfg, {
      nowMs: frame.timestampMs,
      rideStatus: this.rideStatus,
      rideStartedAtMs: this.ride.startedAtMs,
      phase,
      chatAllowed: this.ride.chatAllowed,
      silentMode: this.ride.silentMode,
      lastDecisionAtMs: this.lastDecisionAtMs,
      priorDecisions: this.priorDecisions,
      speakApprovedAtMs: this.speakApprovedAtMs,
      lastRiderSpeechAtMs: this.lastRiderSpeechAtMs,
      riderCallActiveUntilMs: this.riderCallActiveUntilMs,
      emergencyActive: this.emergencyActive,
    }, obs);

    this.emit('driver_speech', frame.timestampMs, obs.confidence, obs.speakerSimilarity, obs.windows, verdict);
    if (verdict === 'driver_warned' || verdict === 'pending_rider_confirmation' || verdict === 'auto_confirmed') {
      this.lastDecisionAtMs = frame.timestampMs;
      this.priorDecisions += 1;
    }
    this.resetStreak();
    return verdict;
  }

  private resetStreak(): void {
    this.streak = 0;
    this.streakSimSum = 0;
    this.streakConfSum = 0;
  }

  private resetRuns(): void {
    this.resetStreak();
    this.inMusicRun = false;
    this.inForeignSpeechRun = false;
  }

  /**
   * End of ride: fold the good in-car windows into the working print so the
   * next ride starts from cabin acoustics instead of a quiet room. Bounded —
   * see SpeakerVerifier.adapt — so the print can never be walked onto someone
   * else one ride at a time.
   */
  adaptPrint(nowMs: number): boolean {
    if (!this.cfg.printAdaptation) return false;
    if (this.adaptationPool.length < this.cfg.printAdaptationMinWindows) return false;
    const ok = this.verifier.adapt(this.adaptationPool, this.cfg.printAdaptationMaxDrift);
    this.adaptationPool = [];
    if (ok) this.emit('print_adapted', nowMs, null, this.verifier.driftFromAnchor, 0, 'logged');
    return ok;
  }

  private emit(
    kind: AudioEventKind, atMs: number,
    confidence: number | null, similarity: number | null,
    windows: number, verdict: Verdict,
  ): void {
    const startedAt = this.ride ? this.ride.startedAtMs : atMs;
    this.onEvent({
      kind,
      atOffsetMs: Math.max(0, atMs - startedAt),
      confidence,
      speakerSimilarity: similarity,
      windows,
      verdict,
    });
  }
}
