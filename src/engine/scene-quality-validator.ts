import { existsSync } from 'node:fs';
import { ReelLayout, ReelLayoutSchema, VGN_REEL_LAYOUT_V1 } from '../config/reel-layout.js';
import { APPROVED_ACTION_SPRITES } from '../domain/asset-coverage.js';
import { OFFICIAL_CONCEPT_A_PROFILE, Storyboard } from '../domain/storyboard-schemas.js';
import { Timeline } from './timeline-builder.js';

export interface SceneQualityIssue {
  sceneIndex: number | null;
  code:
    | 'CHARACTER_PROFILE_MISMATCH'
    | 'MISSING_VISUAL_ASSET'
    | 'UNSUPPORTED_ANIMATION_ACTION'
    | 'INVALID_SCENE_DURATION'
    | 'BROKEN_TRANSITION'
    | 'INVALID_LAYOUT'
    | 'DUPLICATE_SCENE_ASSET';
  message: string;
}

export interface SceneQualityOptions {
  allowRepeatedAssetScenes?: number[];
}

export interface SceneQualityValidationResult {
  valid: boolean;
  issues: SceneQualityIssue[];
}

export class SceneQualityValidator {
  validate(
    storyboard: Storyboard,
    timeline: Timeline,
    layout: ReelLayout = VGN_REEL_LAYOUT_V1,
    baseDir: string = process.cwd(),
    options: SceneQualityOptions = {},
  ): SceneQualityValidationResult {
    const issues: SceneQualityIssue[] = [];

    const layoutCheck = ReelLayoutSchema.safeParse(layout);
    if (!layoutCheck.success) {
      issues.push({
        sceneIndex: null,
        code: 'INVALID_LAYOUT',
        message: layoutCheck.error.issues.map((i) => i.message).join('; '),
      });
    }

    if (storyboard.characterProfileId !== OFFICIAL_CONCEPT_A_PROFILE.id) {
      issues.push({
        sceneIndex: null,
        code: 'CHARACTER_PROFILE_MISMATCH',
        message: `Expected characterProfileId "${OFFICIAL_CONCEPT_A_PROFILE.id}", got "${storyboard.characterProfileId}"`,
      });
    }

    const sbByIndex = new Map(storyboard.scenes.map((s) => [s.sceneIndex, s]));
    const allowedRepeated = new Set(options.allowRepeatedAssetScenes ?? []);
    const seenAssets = new Map<string, number>();

    for (const tScene of timeline.scenes) {
      const sbScene = sbByIndex.get(tScene.sceneIndex);

      if (tScene.duration < 1.0 || tScene.duration > 20.0) {
        issues.push({
          sceneIndex: tScene.sceneIndex,
          code: 'INVALID_SCENE_DURATION',
          message: `Scene ${tScene.sceneIndex} duration (${tScene.duration}s) is outside [1.0s, 20.0s] pacing bounds`,
        });
      }

      if (tScene.transitionDurationS < 0 || tScene.transitionDurationS >= tScene.duration / 2) {
        issues.push({
          sceneIndex: tScene.sceneIndex,
          code: 'BROKEN_TRANSITION',
          message: `Scene ${tScene.sceneIndex} transitionDurationS (${tScene.transitionDurationS}s) is invalid for duration ${tScene.duration}s`,
        });
      }

      const { imageAssetPath, animationAssetPath } = tScene.assetReferences;
      const hasImage = Boolean(imageAssetPath && existsSync(imageAssetPath));
      const hasAnim = Boolean(animationAssetPath && existsSync(animationAssetPath));

      if (!hasImage && !hasAnim) {
        issues.push({
          sceneIndex: tScene.sceneIndex,
          code: 'MISSING_VISUAL_ASSET',
          message: `Scene ${tScene.sceneIndex} has no existing imageAssetPath or animationAssetPath`,
        });
      }

      const assetKey = animationAssetPath ?? imageAssetPath;
      if (assetKey && !allowedRepeated.has(tScene.sceneIndex)) {
        const prevScene = seenAssets.get(assetKey);
        if (prevScene !== undefined) {
          issues.push({
            sceneIndex: tScene.sceneIndex,
            code: 'DUPLICATE_SCENE_ASSET',
            message: `Scene ${tScene.sceneIndex} reuses identical asset "${assetKey}" from Scene ${prevScene} without explicit allowRepeatedAssetScenes`,
          });
        } else {
          seenAssets.set(assetKey, tScene.sceneIndex);
        }
      }

      if (tScene.animationMode === '2D_RIG' && !hasAnim && sbScene) {
        const relSprite = APPROVED_ACTION_SPRITES[sbScene.characterAction];
        if (!relSprite || !existsSync(`${baseDir}/${relSprite}`.replace(/\\/g, '/'))) {
          issues.push({
            sceneIndex: tScene.sceneIndex,
            code: 'UNSUPPORTED_ANIMATION_ACTION',
            message: `Scene ${tScene.sceneIndex} uses unsupported 2D_RIG action "${sbScene.characterAction}" with no pre-rendered clip`,
          });
        }
      }
    }

    return {
      valid: issues.length === 0,
      issues,
    };
  }
}
