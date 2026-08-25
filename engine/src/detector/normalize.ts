// Adaptive score normalisation (AS-Norm) for stage C.
//
// WHY THIS EXISTS. A raw cosine score against the enrolled print is not
// comparable between conditions: the same chauffeur saying the same sentence
// scores differently on a quiet street and on a rough road at 100 km/h with
// the AC on. A fixed threshold (we shipped 0.68) therefore means different
// things at different moments — too strict in noise, too loose in quiet.
//
// AS-Norm fixes this by measuring the score against IMPOSTORS SCORED ON THE
// SAME AUDIO. We keep a cohort of embeddings from other people; for a test
// window we take the top-K most similar impostors and z-score the real score
// against that local distribution. If the window is noisy, impostor scores
// rise too, and the normalisation cancels the shift out.
//
// The symmetric form normalises on both sides — test-vs-cohort and
// enrolment-vs-cohort — which is the standard formulation:
//
//     z = ½·[ (s − μ_test)/σ_test + (s − μ_enrol)/σ_enrol ]
//
// The cohort must contain NO recording of this chauffeur, or he normalises
// against himself and every score collapses toward zero.

import { cosineSimilarity, type Embedding } from './speaker.ts';

export interface CohortSide {
  mean: number;
  std: number;
}

/** Top-K scores of `probe` against the cohort, as mean/std. */
function topKStats(probe: Embedding, cohort: readonly Embedding[], topK: number): CohortSide {
  if (cohort.length === 0) return { mean: 0, std: 1 };
  const scores = cohort.map(c => cosineSimilarity(probe, c)).sort((a, b) => b - a);
  const k = Math.max(1, Math.min(topK, scores.length));
  const top = scores.slice(0, k);
  const mean = top.reduce((a, b) => a + b, 0) / k;
  const variance = top.reduce((a, b) => a + (b - mean) * (b - mean), 0) / k;
  // A degenerate cohort (all-identical scores) must not divide by zero.
  return { mean, std: Math.max(Math.sqrt(variance), 1e-3) };
}

export class ScoreNormalizer {
  private readonly cohort: readonly Embedding[];
  private readonly topK: number;
  /** The enrolment side never changes during a ride — compute it once. */
  private enrolSide: CohortSide | null = null;

  constructor(cohort: readonly Embedding[], topK = 30) {
    this.cohort = cohort;
    this.topK = topK;
  }

  get size(): number { return this.cohort.length; }

  /** Prime the enrolment-side statistics for a given voice print. */
  primeEnrolment(print: Embedding): void {
    this.enrolSide = topKStats(print, this.cohort, this.topK);
  }

  /**
   * Normalise a raw cosine score. With no usable cohort this returns the raw
   * score unchanged, so the caller degrades to the old behaviour rather than
   * failing — a monitor that stops working is worse than one that is blunt.
   */
  normalize(rawScore: number, testEmbedding: Embedding, print: Embedding): number {
    if (this.cohort.length < 2) return rawScore;
    if (!this.enrolSide) this.primeEnrolment(print);
    const enrol = this.enrolSide as CohortSide;
    const test = topKStats(testEmbedding, this.cohort, this.topK);
    return 0.5 * ((rawScore - test.mean) / test.std + (rawScore - enrol.mean) / enrol.std);
  }
}
