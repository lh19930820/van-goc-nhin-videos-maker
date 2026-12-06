import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AnimationActionId, AnimationActionIdSchema } from './storyboard-schemas.js';

export interface ActionAssetCoverage {
  actionId: AnimationActionId;
  supported: boolean;
  spritePath: string | null;
  existsOnDisk: boolean;
  recommendation: string | null;
}

export interface AssetCoverageReport {
  totalActions: number;
  supportedCount: number;
  unsupportedCount: number;
  supported: ActionAssetCoverage[];
  unsupported: ActionAssetCoverage[];
}

export const APPROVED_ACTION_SPRITES: Partial<Record<AnimationActionId, string>> = {
  idle_breathing: join('assets', 'characters', 'official', 'poses', '01-standing-front.png'),
  walking: join('assets', 'characters', 'official', 'poses', '04-walking.png'),
  sitting: join('assets', 'characters', 'official', 'poses', '05-sitting-thinking.png'),
  thinking: join('assets', 'characters', 'official', 'poses', '05-sitting-thinking.png'),
  disappointed: join('assets', 'characters', 'official', 'expressions', '03-sad.png'),
  pointing: join('assets', 'characters', 'official', 'poses', '06-explaining.png'),
};

const UNSUPPORTED_RECOMMENDATIONS: Partial<Record<AnimationActionId, string>> = {
  running: 'High priority if dynamic urgency scenes are planned; otherwise use walking or AI_I2V.',
  head_nod: 'Medium priority; can be represented by 01-standing-front.png with subtle vertical bob.',
  head_turn: 'Low priority; can be covered by 02-side-profile.png when side-view transition is approved.',
  bowing: 'Low priority; only needed for apology/gratitude scripts.',
};

export function auditAnimationAssetCoverage(baseDir: string = process.cwd()): AssetCoverageReport {
  const supported: ActionAssetCoverage[] = [];
  const unsupported: ActionAssetCoverage[] = [];

  for (const actionId of AnimationActionIdSchema.options) {
    const rel = APPROVED_ACTION_SPRITES[actionId] ?? null;
    const existsOnDisk = rel ? existsSync(join(baseDir, rel)) : false;
    const entry: ActionAssetCoverage = {
      actionId,
      supported: Boolean(rel && existsOnDisk),
      spritePath: rel,
      existsOnDisk,
      recommendation: rel ? null : (UNSUPPORTED_RECOMMENDATIONS[actionId] ?? null),
    };
    if (entry.supported) {
      supported.push(entry);
    } else {
      unsupported.push(entry);
    }
  }

  return {
    totalActions: AnimationActionIdSchema.options.length,
    supportedCount: supported.length,
    unsupportedCount: unsupported.length,
    supported,
    unsupported,
  };
}
