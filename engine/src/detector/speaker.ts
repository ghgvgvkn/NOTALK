// Stage C — "is it THE CHAUFFEUR?" Voice-print matching.
//
// The chauffeur records ~20s at onboarding; a speaker-embedding model
// (ECAPA2 / ReDimNet class) turns it into a vector stored in
// driver_voiceprints. During a ride each speech window is embedded the same
// way and compared by cosine similarity.
//
// THREE OUTCOMES, NOT TWO. A bare threshold turns every ambiguous window into
// a confident accusation. Two people talking over each other produce an
// embedding that sits between both of them; so does a far-end voice coming out
// of a phone earpiece. Those land in a margin band around the threshold and are
// returned as `inconclusive` — never counted for or against the chauffeur.
//
// The score is normalised (see normalize.ts) before it is compared, so the
// threshold means the same thing on a quiet street and on a rough road.
//
// A passenger — or a passenger's phone call — never matches the enrolled
// print, so it never triggers. The embedding MODEL is a native adapter; the
// maths and the thresholding live here and are fully tested.

import type { ScoreNormalizer } from './normalize.ts';

export type Embedding = ReadonlyArray<number>;

export type SpeakerDecision = 'target' | 'nontarget' | 'inconclusive';

export interface SpeakerResult {
  raw: number;
  normalized: number;
  decision: SpeakerDecision;
}

export interface SpeakerEmbedder {
  /** Turn a mono PCM window into a speaker embedding. Native adapter. */
  embed(pcm: Float32Array, sampleRateHz: number): Promise<Embedding>;
}

export function cosineSimilarity(a: Embedding, b: Embedding): number {
  if (a.length !== b.length || a.length === 0) throw new Error('EMBEDDING_DIM_MISMATCH');
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** Mean of several embeddings, re-normalised to unit length. */
export function averageEmbedding(list: readonly Embedding[]): Embedding {
  if (list.length === 0) throw new Error('EMPTY_EMBEDDING_SET');
  const dim = list[0].length;
  const out = new Array<number>(dim).fill(0);
  for (const e of list) {
    if (e.length !== dim) throw new Error('EMBEDDING_DIM_MISMATCH');
    for (let i = 0; i < dim; i++) out[i] += e[i];
  }
  let norm = 0;
  for (let i = 0; i < dim; i++) { out[i] /= list.length; norm += out[i] * out[i]; }
  norm = Math.sqrt(norm);
  if (norm === 0) return out;
  return out.map(v => v / norm);
}

export class SpeakerVerifier {
  /** The enrolment recording. This is the anchor and never changes. */
  private readonly anchor: Embedding;
  /** The print actually used for scoring — may be channel-adapted in-car. */
  private print: Embedding;
  private readonly normalizer: ScoreNormalizer | null;

  constructor(enrolledPrint: Embedding, normalizer: ScoreNormalizer | null = null) {
    if (enrolledPrint.length === 0) throw new Error('EMPTY_VOICEPRINT');
    this.anchor = enrolledPrint;
    this.print = enrolledPrint;
    this.normalizer = normalizer;
    if (normalizer) normalizer.primeEnrolment(enrolledPrint);
  }

  /** Raw similarity against the enrolled print (0..1-ish). */
  similarity(windowEmbedding: Embedding): number {
    return cosineSimilarity(this.print, windowEmbedding);
  }

  /** Normalised score — comparable across noise conditions. */
  score(windowEmbedding: Embedding): number {
    const raw = this.similarity(windowEmbedding);
    return this.normalizer ? this.normalizer.normalize(raw, windowEmbedding, this.print) : raw;
  }

  /**
   * The full verdict for one window. `margin` is the half-width of the
   * inconclusive band around the threshold: inside it we admit we do not know.
   */
  verify(windowEmbedding: Embedding, threshold: number, margin: number): SpeakerResult {
    const raw = this.similarity(windowEmbedding);
    const normalized = this.normalizer
      ? this.normalizer.normalize(raw, windowEmbedding, this.print)
      : raw;
    let decision: SpeakerDecision;
    if (normalized >= threshold + margin) decision = 'target';
    else if (normalized <= threshold - margin) decision = 'nontarget';
    else decision = 'inconclusive';
    return { raw, normalized, decision };
  }

  isDriver(windowEmbedding: Embedding, threshold: number): boolean {
    return this.similarity(windowEmbedding) >= threshold;
  }

  /**
   * Channel adaptation. The enrolment was recorded in a quiet room; the cabin
   * is not one. Blending in windows that matched WELL, in the car, moves the
   * print toward in-car acoustics and cuts false accusations.
   *
   * Guarded, because an unbounded adaptive print can be walked onto a
   * different person one ride at a time: only high-margin windows qualify,
   * and the adapted print may never drift further than `maxDrift` (cosine)
   * from the enrolment anchor. If it would, the update is refused.
   */
  adapt(windows: readonly Embedding[], maxDrift: number): boolean {
    if (windows.length === 0) return false;
    const candidate = averageEmbedding([this.anchor, ...windows]);
    if (cosineSimilarity(this.anchor, candidate) < 1 - maxDrift) return false;
    this.print = candidate;
    if (this.normalizer) this.normalizer.primeEnrolment(candidate);
    return true;
  }

  /** How far the working print has moved from the enrolment recording. */
  get driftFromAnchor(): number {
    return 1 - cosineSimilarity(this.anchor, this.print);
  }
}
