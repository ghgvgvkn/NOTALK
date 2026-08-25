// Window quality gate.
//
// A speaker embedding computed from a bad window is not a weak opinion — it is
// a meaningless one, and meaningless scores are what put an innocent chauffeur
// in front of a rider confirmation dialog. So we refuse to score windows that
// cannot carry a verdict: too short, too quiet against the road noise, or
// clipped by someone shouting into the phone.
//
// This is deliberately conservative. Discarding a window costs nothing — the
// chauffeur has to be silent for consecutive windows before anything happens,
// so a dropped one only ever delays a true detection.

export interface WindowQuality {
  usable: boolean;
  /**
   * 0..1 — scales decision confidence, so audio we MEASURED and found poor can
   * never reach the auto-confirm bar. Unknown quality is not poor quality: when
   * the adapter cannot measure SNR this stays 1 and the window is judged on the
   * other evidence. Penalising adapters for not measuring would quietly disable
   * a configured feature, which is worse than being blunt.
   */
  score: number;
  measured: boolean;
  reason: 'ok' | 'too_short' | 'too_quiet' | 'clipped';
}

export interface QualityInput {
  durationMs: number;
  /** Speech level over the noise floor, in dB. Adapters can supply this. */
  snrDb?: number;
  /** Share of samples at full scale, 0..1. */
  clippedFraction?: number;
}

export interface QualityLimits {
  minWindowMs: number;
  minSnrDb: number;
  maxClippedFraction: number;
}

export function assessWindow(input: QualityInput, limits: QualityLimits): WindowQuality {
  if (input.durationMs < limits.minWindowMs) {
    return { usable: false, score: 0, measured: false, reason: 'too_short' };
  }
  if (input.clippedFraction != null && input.clippedFraction > limits.maxClippedFraction) {
    return { usable: false, score: 0, measured: true, reason: 'clipped' };
  }
  if (input.snrDb == null) return { usable: true, score: 1, measured: false, reason: 'ok' };
  if (input.snrDb < limits.minSnrDb) {
    return { usable: false, score: 0, measured: true, reason: 'too_quiet' };
  }
  // Map SNR from the floor to +20 dB onto 0.5..1.
  const span = Math.max(1, 20 - limits.minSnrDb);
  const score = 0.5 + 0.5 * Math.min(1, (input.snrDb - limits.minSnrDb) / span);
  return { usable: true, score, measured: true, reason: 'ok' };
}
