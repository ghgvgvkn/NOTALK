// Driver voice-print enrollment — the 20 seconds everything depends on.
// Captures PCM, checks quality (long enough, loud enough, not clipped),
// embeds it, and returns the print for driver_voiceprints.

import type { Embedding, SpeakerEmbedder } from './speaker.ts';
import { rmsOf } from './vad.ts';

export interface EnrollmentResult {
  embedding: Embedding;
  sampleSeconds: number;
  quality: number;          // 0..1
  modelVersion: string;
}

export const ENROLLMENT_MIN_SECONDS = 15;
export const ENROLLMENT_TARGET_SECONDS = 20;

export async function enrollVoicePrint(args: {
  pcm: Float32Array;
  sampleRateHz: number;
  embedder: SpeakerEmbedder;
  modelVersion?: string;
}): Promise<EnrollmentResult> {
  const seconds = args.pcm.length / args.sampleRateHz;
  if (seconds < ENROLLMENT_MIN_SECONDS) {
    throw new Error('ENROLLMENT_TOO_SHORT');
  }
  const rms = rmsOf(args.pcm);
  if (rms < 0.01) throw new Error('ENROLLMENT_TOO_QUIET');

  let clipped = 0;
  for (let i = 0; i < args.pcm.length; i++) {
    if (Math.abs(args.pcm[i]) > 0.985) clipped += 1;
  }
  const clipRatio = clipped / args.pcm.length;
  if (clipRatio > 0.05) throw new Error('ENROLLMENT_CLIPPED');

  const embedding = await args.embedder.embed(args.pcm, args.sampleRateHz);
  const lengthScore = Math.min(1, seconds / ENROLLMENT_TARGET_SECONDS);
  const levelScore = Math.min(1, rms / 0.1);
  const quality = Math.round((lengthScore * 0.6 + levelScore * 0.4) * 1000) / 1000;

  return {
    embedding,
    sampleSeconds: Math.round(seconds),
    quality,
    modelVersion: args.modelVersion ?? 'ecapa-tdnn-1.0',
  };
}
