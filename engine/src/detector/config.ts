// The VERY deep detector configuration — 1:1 mirror of the `silence_detector_config`
// table (0005_silence_monitor.sql). The app fetches the live row from the backend;
// these defaults match the SQL defaults so offline behaviour is identical.

export interface DetectorConfig {
  // stage A · voice activity
  vadEngine: 'silero' | 'cobra' | 'webrtc' | 'energy';
  vadSensitivity: number;          // 0..1
  minSpeechMs: number;
  // stage B · music & lyrics rejection
  musicGateEnabled: boolean;
  musicProbThreshold: number;      // suppress when P(music) above this
  singingSuppression: boolean;
  playlistBoost: boolean;          // stricter while the rider's playlist is playing
  // stage C · who is speaking (driver voice-print match)
  speakerMatchThreshold: number;   // cosine similarity vs enrolled print
  speakerWindowMs: number;
  consecutiveWindowsRequired: number;
  decisionCooldownS: number;
  /** Score normalisation, so one threshold means the same thing in any noise. */
  scoreNormalization: 'none' | 'asnorm';
  cohortTopK: number;
  /** Half-width of the band around the threshold we refuse to judge. */
  inconclusiveMargin: number;
  /** Two voices at once → the embedding is a blend. Never judge those. */
  overlapProbThreshold: number;
  /** A speaker-conditioned VAD (personal VAD) replaces stage A+C when present. */
  personalVadEnabled: boolean;
  personalVadTargetThreshold: number;
  // window quality — a meaningless embedding must never accuse anyone
  minWindowMs: number;
  minSnrDb: number;
  maxClippedFraction: number;
  // channel adaptation of the print, bounded so it can't be walked onto someone else
  printAdaptation: boolean;
  printAdaptationMinWindows: number;
  printAdaptationMaxDrift: number;
  // who is ALLOWED to talk
  ignorePassengerSpeech: boolean;  // rider phone calls never trigger
  driverPhoneCallPolicy: 'violation' | 'warn_only' | 'allowed';
  askToSpeakWindowS: number;
  /**
   * The rider is on a phone call. Their own device tells us. While it lasts the
   * cabin holds the rider's voice AND a far-end voice from the earpiece, and
   * the two mix with anything else — so we stop judging entirely rather than
   * guess. The rider may talk as much as they like; that was always the point.
   */
  riderCallSuspends: boolean;
  riderCallTailS: number;
  /**
   * FALSE, deliberately. A rider talking to someone else is not an invitation
   * to the chauffeur, so a phone call must NOT open his reply window.
   */
  riderCallOpensReplyWindow: boolean;
  // grace periods (founder rule): off at pickup, off at drop-off, on in between
  startGraceS: number;
  endGraceS: number;
  endGraceRadiusM: number;
  // rider-first conversation (founder rule): if the RIDER speaks first, the
  // driver may answer inside this window; if the DRIVER speaks first — alarm.
  allowRiderInitiated: boolean;
  riderReplyWindowS: number;
  // ride-start voice check: confirm the person driving matches the enrolled print
  verifyPrintAtStart: boolean;
  blockRideOnPrintMismatch: boolean;
  // what happens on detection
  driverWarningFirst: boolean;
  notifyRiderOnViolation: boolean;
  riderConfirmationRequired: boolean;
  autoConfirmConfidence: number;   // above this, no rider check needed
  // safety
  emergencyAutoUnmute: boolean;
  emergencyKeywords: string[];
  // runtime budget
  sampleRateHz: number;
  maxBatteryDrainPctPerHr: number;
}

export const DEFAULT_DETECTOR_CONFIG: DetectorConfig = {
  vadEngine: 'silero',
  vadSensitivity: 0.60,
  minSpeechMs: 900,
  musicGateEnabled: true,
  musicProbThreshold: 0.55,
  singingSuppression: true,
  playlistBoost: true,
  speakerMatchThreshold: 0.68,
  speakerWindowMs: 2500,
  consecutiveWindowsRequired: 3,
  decisionCooldownS: 20,
  scoreNormalization: 'asnorm',
  cohortTopK: 30,
  inconclusiveMargin: 0.06,
  overlapProbThreshold: 0.50,
  personalVadEnabled: false,
  personalVadTargetThreshold: 0.70,
  minWindowMs: 700,
  minSnrDb: 6,
  maxClippedFraction: 0.02,
  printAdaptation: true,
  printAdaptationMinWindows: 8,
  printAdaptationMaxDrift: 0.12,
  ignorePassengerSpeech: true,
  driverPhoneCallPolicy: 'violation',
  askToSpeakWindowS: 120,
  riderCallSuspends: true,
  riderCallTailS: 5,
  riderCallOpensReplyWindow: false,
  startGraceS: 60,
  endGraceS: 60,
  endGraceRadiusM: 150,
  allowRiderInitiated: true,
  riderReplyWindowS: 30,
  verifyPrintAtStart: true,
  blockRideOnPrintMismatch: false,
  driverWarningFirst: true,
  notifyRiderOnViolation: true,
  riderConfirmationRequired: true,
  autoConfirmConfidence: 0.92,
  emergencyAutoUnmute: true,
  emergencyKeywords: ['help', 'ساعدوني', 'النجدة'],
  sampleRateHz: 16000,
  maxBatteryDrainPctPerHr: 6.0,
};
