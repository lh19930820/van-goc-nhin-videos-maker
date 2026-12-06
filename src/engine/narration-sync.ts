import { SpeechAlignmentResult } from '../domain/audio-schemas.js';
import { Timeline } from './timeline-builder.js';

export type AudioOverflowPolicy = 'EXTEND_VIDEO' | 'REJECT';

export interface SceneAudioSyncEntry {
  segmentIndex: number;
  sceneIndex: number;
  startTime: number;
  endTime: number;
}

export interface NarrationSyncPlan {
  audioDurationS: number;
  originalVideoDurationS: number;
  targetVideoDurationS: number;
  videoExtendS: number;
  audioPadToS: number | null;
  overflowed: boolean;
  sceneSyncMap: SceneAudioSyncEntry[];
}

export class NarrationSync {
  /**
   * Computes a non-truncating synchronization plan between narration audio,
   * speech alignment segments, and the assembled video timeline.
   */
  plan(
    timeline: Timeline,
    alignment: SpeechAlignmentResult,
    audioDurationS: number,
    overflowPolicy: AudioOverflowPolicy = 'EXTEND_VIDEO',
  ): NarrationSyncPlan {
    if (!Number.isFinite(audioDurationS) || audioDurationS <= 0) {
      throw new Error(`NarrationSync: Invalid audioDurationS (${audioDurationS})`);
    }

    const lastSeg = alignment.segments[alignment.segments.length - 1];
    if (lastSeg && lastSeg.endTime > audioDurationS + 0.25) {
      throw new Error(
        `NarrationSync: Last aligned segment endTime (${lastSeg.endTime}s) exceeds audioDurationS (${audioDurationS}s); narration would be truncated`,
      );
    }

    const originalVideoDurationS = timeline.totalDuration;
    const overflowed = audioDurationS > originalVideoDurationS + 0.05;

    if (overflowed && overflowPolicy === 'REJECT') {
      throw new Error(
        `NarrationOverflowError: Audio duration (${audioDurationS}s) exceeds video timeline (${originalVideoDurationS}s)`,
      );
    }

    const targetVideoDurationS = overflowed
      ? Number(audioDurationS.toFixed(3))
      : originalVideoDurationS;
    const videoExtendS = overflowed
      ? Number((audioDurationS - originalVideoDurationS).toFixed(3))
      : 0;
    const audioPadToS = !overflowed && audioDurationS < originalVideoDurationS
      ? originalVideoDurationS
      : null;

    const sceneSyncMap: SceneAudioSyncEntry[] = alignment.segments.map((seg) => {
      const matchingScene =
        timeline.scenes.find(
          (s) => seg.startTime >= s.startTime - 0.05 && seg.startTime < s.endTime,
        ) ?? timeline.scenes[timeline.scenes.length - 1]!;

      return {
        segmentIndex: seg.segmentIndex,
        sceneIndex: matchingScene.sceneIndex,
        startTime: seg.startTime,
        endTime: seg.endTime,
      };
    });

    return {
      audioDurationS,
      originalVideoDurationS,
      targetVideoDurationS,
      videoExtendS,
      audioPadToS,
      overflowed,
      sceneSyncMap,
    };
  }
}
