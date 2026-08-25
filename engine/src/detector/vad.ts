// Stage A — "is anyone speaking?" Voice-activity detection.
//
// Production uses Silero (ONNX) or Cobra via a native adapter implementing
// VadEngine. EnergyVad is a real, dependency-free fallback (RMS + hangover)
// used for tests, the simulator, and as a safety net if a native model fails
// to load — it gates the expensive stages, it never accuses anyone by itself.

export interface VadFrame {
  pcm?: Float32Array;        // mono PCM window
  rms?: number;              // precomputed loudness 0..1 (adapters may supply this)
  speechProb?: number;       // model-supplied P(speech), if the engine ran natively
}

export interface VadEngine {
  /** Probability 0..1 that this window contains speech-like audio. */
  speechProb(frame: VadFrame): number;
}

export function rmsOf(pcm: Float32Array): number {
  if (pcm.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) sum += pcm[i] * pcm[i];
  return Math.sqrt(sum / pcm.length);
}

/**
 * Energy VAD with hangover: loudness over an adaptive floor counts as speech,
 * and speech "hangs" for a few frames so word gaps don't reset detection.
 */
export class EnergyVad implements VadEngine {
  private noiseFloor = 0.005;
  private hang = 0;
  private readonly hangFrames: number;

  constructor(hangFrames = 3) {
    this.hangFrames = hangFrames;
  }

  speechProb(frame: VadFrame): number {
    if (frame.speechProb != null) return frame.speechProb;
    const rms = frame.rms ?? (frame.pcm ? rmsOf(frame.pcm) : 0);
    // slow noise-floor tracking (only downward drift is fast)
    this.noiseFloor = rms < this.noiseFloor
      ? this.noiseFloor * 0.9 + rms * 0.1
      : this.noiseFloor * 0.999 + rms * 0.001;
    const snr = rms / Math.max(this.noiseFloor, 1e-4);
    let p = snr > 3 ? Math.min(1, (snr - 3) / 6 + 0.5) : snr / 6;
    if (p >= 0.5) this.hang = this.hangFrames;
    else if (this.hang > 0) { this.hang -= 1; p = Math.max(p, 0.55); }
    return p;
  }
}

/** Adapter slot for the real model — plug react-native + ONNX Silero in here. */
export class SileroVadAdapter implements VadEngine {
  private readonly infer: (pcm: Float32Array) => number;
  constructor(infer: (pcm: Float32Array) => number) {
    this.infer = infer;
  }
  speechProb(frame: VadFrame): number {
    if (frame.speechProb != null) return frame.speechProb;
    if (!frame.pcm) return 0;
    return this.infer(frame.pcm);
  }
}
