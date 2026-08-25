// Stage B — "is it just the song?" Music & lyrics rejection.
//
// Sung vocals are the classic false positive: a YAMNet-class classifier calls
// them "speech". Production adapters (MediaPipe AudioClassifier on Android,
// Apple SoundAnalysis on iOS) supply P(music)/P(singing) per window; this gate
// decides whether to SUPPRESS the window before it can ever reach speaker
// verification. While the rider's playlist is playing, `playlistBoost` raises
// the bar further — we KNOW music is in the cabin.

import type { DetectorConfig } from './config.ts';

export interface MusicObservation {
  musicProb?: number;    // P(music) from the native classifier
  singingProb?: number;  // P(singing voice), if the classifier separates it
}

export interface MusicGate {
  /** true = window is (probably) the soundtrack — suppress it. */
  suppress(obs: MusicObservation, playlistPlaying: boolean): boolean;
}

export class ClassifierMusicGate implements MusicGate {
  private readonly cfg: DetectorConfig;

  constructor(cfg: DetectorConfig) {
    this.cfg = cfg;
  }

  suppress(obs: MusicObservation, playlistPlaying: boolean): boolean {
    if (!this.cfg.musicGateEnabled) return false;
    let threshold = this.cfg.musicProbThreshold;
    if (this.cfg.playlistBoost && playlistPlaying) threshold = Math.max(0.05, threshold - 0.25);
    const music = obs.musicProb ?? 0;
    if (music >= threshold) return true;
    if (this.cfg.singingSuppression && (obs.singingProb ?? 0) >= threshold) return true;
    return false;
  }
}
