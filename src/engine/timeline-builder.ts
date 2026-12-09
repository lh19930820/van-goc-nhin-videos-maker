import { z } from 'zod';
import { Storyboard } from '../domain/storyboard-schemas.js';

export const TransitionTypeSchema = z.enum(['cut', 'fade_in', 'fade_out', 'crossfade']);
export type TransitionType = z.infer<typeof TransitionTypeSchema>;

export const CameraMotionSchema = z.enum(['static', 'pan', 'zoom_in', 'zoom_out']);
export type CameraMotion = z.infer<typeof CameraMotionSchema>;

export const AssetReferenceSchema = z.object({
  imageAssetPath: z.string().min(1).optional(),
  imageChecksumSha256: z.string().length(64).optional(),
  animationAssetPath: z.string().min(1).optional(),
  animationChecksumSha256: z.string().length(64).optional(),
});
export type AssetReference = z.infer<typeof AssetReferenceSchema>;

export const TimelineSceneSchema = z.object({
  sceneIndex: z.number().int().nonnegative(),
  startTime: z.number().finite().nonnegative(),
  endTime: z.number().finite().positive(),
  duration: z.number().finite().positive(),
  transitionIn: TransitionTypeSchema,
  transitionOut: TransitionTypeSchema,
  transitionDurationS: z.number().finite().nonnegative(),
  cameraMotion: CameraMotionSchema,
  animationMode: z.enum(['2D_RIG', 'AI_I2V']),
  assetReferences: AssetReferenceSchema,
});
export type TimelineScene = z.infer<typeof TimelineSceneSchema>;

export const TimelineSchema = z.object({
  jobId: z.string().min(1),
  scriptVersionId: z.string().min(1),
  storyboardVersion: z.number().int().positive(),
  totalDuration: z.number().finite().positive(),
  scenes: z.array(TimelineSceneSchema).min(1),
});
export type Timeline = z.infer<typeof TimelineSchema>;

export interface SceneAssetInput {
  sceneIndex: number;
  durationS: number;
  imageAssetPath?: string;
  imageChecksumSha256?: string;
  animationAssetPath?: string;
  animationChecksumSha256?: string;
  transitionIn?: TransitionType;
  transitionOut?: TransitionType;
  transitionDurationS?: number;
  cameraMotion?: CameraMotion;
}

function parseTransition(raw?: string): TransitionType {
  if (!raw) return 'cut';
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'fade_in' || normalized === 'fade in') return 'fade_in';
  if (normalized === 'fade_out' || normalized === 'fade out') return 'fade_out';
  if (normalized === 'fade' || normalized === 'crossfade') return 'crossfade';
  return 'cut';
}

function selectDynamicCameraMotion(purpose: string, sceneIndex: number): CameraMotion {
  const p = purpose.toUpperCase();
  if (p === 'HOOK') return 'zoom_in';
  if (p === 'ENDING') return 'zoom_out';
  if (p === 'TURNING_POINT') return sceneIndex % 2 === 0 ? 'zoom_in' : 'zoom_out';
  const cycle: CameraMotion[] = ['pan', 'zoom_in', 'zoom_out'];
  return cycle[sceneIndex % cycle.length]!;
}

export class TimelineBuilder {
  /**
   * Builds and validates a deterministic Timeline from an approved Storyboard
   * and its resolved SceneAssetInput records.
   */
  build(storyboard: Storyboard, sceneInputs: SceneAssetInput[]): Timeline {
    if (sceneInputs.length !== storyboard.scenes.length) {
      throw new Error(
        `TimelineBuilder: Expected ${storyboard.scenes.length} scene inputs, got ${sceneInputs.length}`,
      );
    }

    const byIndex = new Map<number, SceneAssetInput>();
    for (const item of sceneInputs) {
      if (byIndex.has(item.sceneIndex)) {
        throw new Error(`TimelineBuilder: Duplicate sceneIndex ${item.sceneIndex}`);
      }
      byIndex.set(item.sceneIndex, item);
    }

    const orderedStoryboardScenes = [...storyboard.scenes].sort(
      (a, b) => a.sceneIndex - b.sceneIndex,
    );

    const timelineScenes: TimelineScene[] = [];
    let cursor = 0;

    for (let i = 0; i < orderedStoryboardScenes.length; i++) {
      const sbScene = orderedStoryboardScenes[i]!;
      const expectedIndex = orderedStoryboardScenes[0]!.sceneIndex + i;
      if (sbScene.sceneIndex !== expectedIndex) {
        throw new Error(
          `TimelineBuilder: Non-continuous sceneIndex; expected ${expectedIndex}, got ${sbScene.sceneIndex}`,
        );
      }

      const input = byIndex.get(sbScene.sceneIndex);
      if (!input) {
        throw new Error(`TimelineBuilder: Missing scene input for sceneIndex ${sbScene.sceneIndex}`);
      }

      if (!Number.isFinite(input.durationS) || input.durationS <= 0) {
        throw new Error(
          `TimelineBuilder: Invalid duration ${input.durationS} for sceneIndex ${sbScene.sceneIndex}`,
        );
      }

      const startTime = Number(cursor.toFixed(6));
      const endTime = Number((cursor + input.durationS).toFixed(6));
      cursor = endTime;

      const transitionIn = input.transitionIn ?? 'cut';
      const transitionOut = input.transitionOut ?? parseTransition(sbScene.transitionToNext);
      const hasFade = transitionIn !== 'cut' || transitionOut !== 'cut';
      const transitionDurationS = input.transitionDurationS ?? (hasFade ? 0.3 : 0);

      if (transitionDurationS < 0 || transitionDurationS >= input.durationS / 2) {
        throw new Error(
          `TimelineBuilder: Invalid transitionDurationS ${transitionDurationS} for scene ${sbScene.sceneIndex} (duration ${input.durationS}s)`,
        );
      }

      timelineScenes.push({
        sceneIndex: sbScene.sceneIndex,
        startTime,
        endTime,
        duration: input.durationS,
        transitionIn,
        transitionOut,
        transitionDurationS,
        cameraMotion: input.cameraMotion ?? selectDynamicCameraMotion(sbScene.purpose, sbScene.sceneIndex),
        animationMode: sbScene.animationMode,
        assetReferences: {
          imageAssetPath: input.imageAssetPath,
          imageChecksumSha256: input.imageChecksumSha256,
          animationAssetPath: input.animationAssetPath,
          animationChecksumSha256: input.animationChecksumSha256,
        },
      });
    }

    const totalDuration = Number(cursor.toFixed(6));
    const timeline: Timeline = {
      jobId: storyboard.jobId,
      scriptVersionId: storyboard.scriptVersionId,
      storyboardVersion: storyboard.storyboardVersion,
      totalDuration,
      scenes: timelineScenes,
    };

    this.validate(timeline);
    return timeline;
  }

  /**
   * Validates an existing Timeline for continuity, no gaps, no overlaps, and positive durations.
   */
  validate(timeline: Timeline): void {
    const parsed = TimelineSchema.parse(timeline);
    let expectedStart = 0;

    for (let i = 0; i < parsed.scenes.length; i++) {
      const s = parsed.scenes[i]!;
      if (Math.abs(s.startTime - expectedStart) > 1e-4) {
        throw new Error(
          `TimelineBuilder: Gap or overlap at scene ${s.sceneIndex}: expected startTime ${expectedStart}, got ${s.startTime}`,
        );
      }
      if (Math.abs(s.endTime - s.startTime - s.duration) > 1e-4) {
        throw new Error(
          `TimelineBuilder: Duration mismatch at scene ${s.sceneIndex}: endTime - startTime != duration`,
        );
      }
      expectedStart = s.endTime;
    }

    if (Math.abs(parsed.totalDuration - expectedStart) > 1e-4) {
      throw new Error(
        `TimelineBuilder: totalDuration (${parsed.totalDuration}) does not match sum of scene durations (${expectedStart})`,
      );
    }
  }
}
