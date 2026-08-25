import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cosineSimilarity, SpeakerVerifier } from '../src/detector/speaker.ts';
import { enrollVoicePrint } from '../src/detector/enrollment.ts';

test('cosine similarity: identical, orthogonal, mismatch', () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.ok(Math.abs(cosineSimilarity([1, 1], [1, 0]) - Math.SQRT1_2) < 1e-9);
  assert.throws(() => cosineSimilarity([1, 0], [1, 0, 0]), /EMBEDDING_DIM_MISMATCH/);
});

test('verifier thresholds the driver print', () => {
  const v = new SpeakerVerifier([1, 0]);
  assert.equal(v.isDriver([1, 0], 0.68), true);        // the driver
  assert.equal(v.isDriver([0, 1], 0.68), false);       // the passenger / a phone call
  assert.equal(v.isDriver([1, 0.9], 0.68), true);      // driver, noisy cabin
  assert.throws(() => new SpeakerVerifier([]), /EMPTY_VOICEPRINT/);
});

const fakeEmbedder = { embed: async () => [1, 0] };

test('enrollment rejects short and silent samples', async () => {
  const short = new Float32Array(16000 * 5).fill(0.1);
  await assert.rejects(
    enrollVoicePrint({ pcm: short, sampleRateHz: 16000, embedder: fakeEmbedder }),
    /ENROLLMENT_TOO_SHORT/,
  );
  const quiet = new Float32Array(16000 * 20).fill(0.0001);
  await assert.rejects(
    enrollVoicePrint({ pcm: quiet, sampleRateHz: 16000, embedder: fakeEmbedder }),
    /ENROLLMENT_TOO_QUIET/,
  );
});

test('enrollment accepts a good 20s sample', async () => {
  const pcm = new Float32Array(16000 * 20);
  for (let i = 0; i < pcm.length; i++) pcm[i] = 0.2 * Math.sin(i / 20);
  const r = await enrollVoicePrint({ pcm, sampleRateHz: 16000, embedder: fakeEmbedder });
  assert.equal(r.sampleSeconds, 20);
  assert.deepEqual(r.embedding, [1, 0]);
  assert.ok(r.quality > 0.8);
  assert.equal(r.modelVersion, 'ecapa-tdnn-1.0');
});
