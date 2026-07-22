// MediaPipe Tasks-Vision hand tracker wrapper. Loads the WASM runtime and model
// from vendored local paths so the app runs fully offline. Browser-only.

import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { RawHand, Handedness, Landmarks } from './recognizer.ts';

export interface HandTrackerResult {
  hands: RawHand[];
}

export class HandTracker {
  private landmarker: HandLandmarker | null = null;
  private lastVideoTime = -1;

  /**
   * Load the model. `assetBase` is where the vendored files live; defaults to
   * the app's public roots.
   */
  async init(wasmBase = '/mediapipe-wasm', modelPath = '/models/hand_landmarker.task'): Promise<void> {
    const fileset = await FilesetResolver.forVisionTasks(wasmBase);
    this.landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: modelPath,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }

  isReady(): boolean {
    return this.landmarker !== null;
  }

  /**
   * Run detection on a video frame. Returns detected hands, or an empty list.
   * `timestampMs` must be monotonically increasing.
   */
  detect(video: HTMLVideoElement, timestampMs: number): HandTrackerResult {
    if (!this.landmarker) return { hands: [] };
    // Avoid re-running on the same frame.
    if (video.currentTime === this.lastVideoTime) return { hands: [] };
    this.lastVideoTime = video.currentTime;

    const result = this.landmarker.detectForVideo(video, timestampMs);
    const hands: RawHand[] = [];
    const handednessArrays =
      (result as { handednesses?: Array<Array<{ categoryName: string; score: number }>> })
        .handednesses ??
      (result as { handedness?: Array<Array<{ categoryName: string; score: number }>> })
        .handedness ??
      [];

    for (let i = 0; i < result.landmarks.length; i++) {
      const lm = result.landmarks[i] as Landmarks;
      const cat = handednessArrays[i]?.[0];
      const handedness: Handedness = cat?.categoryName === 'Left' ? 'Left' : 'Right';
      hands.push({
        landmarks: lm,
        handedness,
        score: cat?.score ?? 0.8,
      });
    }
    return { hands };
  }

  close(): void {
    this.landmarker?.close();
    this.landmarker = null;
  }
}
