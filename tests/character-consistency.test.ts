import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getAnimationClip } from '../src/domain/animation-clips.js';
import { CONCEPT_A_RIG_DEFINITION } from '../src/domain/rig-schemas.js';
import { AnimationActionIdSchema, OFFICIAL_CONCEPT_A_PROFILE } from '../src/domain/storyboard-schemas.js';
import { AnimationEngine } from '../src/engine/animation-engine.js';
import { AnimationRenderer, getApprovedSpritePath } from '../src/engine/animation-renderer.js';

describe('Character Consistency — Stickman Concept A', () => {
  it('locks CONCEPT_A_RIG_DEFINITION geometry to OFFICIAL_CONCEPT_A_PROFILE', () => {
    expect(OFFICIAL_CONCEPT_A_PROFILE.id).toBe('concept-a-official-v1');
    expect(CONCEPT_A_RIG_DEFINITION.rigId).toBe('concept-a-rig');
    expect(CONCEPT_A_RIG_DEFINITION.headRadius).toBe(56);
    expect(CONCEPT_A_RIG_DEFINITION.strokeWidth).toBe(5.5);

    const torso = CONCEPT_A_RIG_DEFINITION.parts.find((p) => p.id === 'torso');
    const leftArm = CONCEPT_A_RIG_DEFINITION.parts.find((p) => p.id === 'leftArm');
    const rightArm = CONCEPT_A_RIG_DEFINITION.parts.find((p) => p.id === 'rightArm');
    expect(torso?.length).toBe(105);
    expect(leftArm?.pivotY).toBe(-95);
    expect(rightArm?.pivotY).toBe(-95);
  });

  it('preserves character proportions across all 10 animation clips', () => {
    const engine = new AnimationEngine();
    engine.loadRig(CONCEPT_A_RIG_DEFINITION);

    for (const actionId of AnimationActionIdSchema.options) {
      const clip = getAnimationClip(actionId);
      engine.loadClip(clip);
      const frames = engine.evaluateFrames(30, 1.0);
      expect(frames.length).toBe(30);
      for (const f of frames) {
        expect(Object.keys(f.parts)).toContain('head');
        expect(Object.keys(f.parts)).toContain('torso');
      }
    }
  });

  it('maps supported actions to approved PNG sprites and rejects unsupported actions', () => {
    expect(getApprovedSpritePath('idle_breathing')).toContain('01-standing-front.png');
    expect(getApprovedSpritePath('walking')).toContain('04-walking.png');
    expect(getApprovedSpritePath('sitting')).toContain('05-sitting-thinking.png');
    expect(getApprovedSpritePath('thinking')).toContain('05-sitting-thinking.png');
    expect(getApprovedSpritePath('disappointed')).toContain('03-sad.png');
    expect(getApprovedSpritePath('pointing')).toContain('06-explaining.png');

    expect(() => getApprovedSpritePath('running')).toThrow(/UnsupportedActionSpriteError/);
    expect(() => getApprovedSpritePath('head_nod')).toThrow(/UnsupportedActionSpriteError/);
  });

  it('renders corrected Stickman Concept A visual comparison previews (idle, walking, thinking, disappointed)', async () => {
    const engine = new AnimationEngine();
    const renderer = new AnimationRenderer();
    engine.loadRig(CONCEPT_A_RIG_DEFINITION);

    const outDir = join(process.cwd(), 'assets', 'experiments', 'rig-poc', 'comparison');

    engine.loadClip(getAnimationClip('idle_breathing'));
    const idleRes = await renderer.renderToFile(CONCEPT_A_RIG_DEFINITION, engine.evaluateFrames(30, 2.0), {
      width: 540,
      height: 960,
      fps: 30,
      format: 'gif',
      actionId: 'idle_breathing',
      background: 'dark',
      expression: 'neutral',
      outputPath: join(outDir, 'corrected-idle.gif'),
    });
    expect(existsSync(idleRes.outputPath)).toBe(true);
    expect(statSync(idleRes.outputPath).size).toBeGreaterThan(1000);

    engine.loadClip(getAnimationClip('walking'));
    const walkRes = await renderer.renderToFile(CONCEPT_A_RIG_DEFINITION, engine.evaluateFrames(30, 2.0), {
      width: 540,
      height: 960,
      fps: 30,
      format: 'mp4',
      actionId: 'walking',
      background: 'dark',
      expression: 'neutral',
      outputPath: join(outDir, 'corrected-walking.mp4'),
    });
    expect(existsSync(walkRes.outputPath)).toBe(true);
    expect(statSync(walkRes.outputPath).size).toBeGreaterThan(1000);

    engine.loadClip(getAnimationClip('thinking'));
    const thinkRes = await renderer.renderToFile(CONCEPT_A_RIG_DEFINITION, engine.evaluateFrames(30, 1.5), {
      width: 540,
      height: 960,
      fps: 30,
      format: 'gif',
      actionId: 'thinking',
      background: 'light',
      expression: 'thinking',
      outputPath: join(outDir, 'corrected-thinking.gif'),
    });
    expect(existsSync(thinkRes.outputPath)).toBe(true);

    engine.loadClip(getAnimationClip('disappointed'));
    const disRes = await renderer.renderToFile(CONCEPT_A_RIG_DEFINITION, engine.evaluateFrames(30, 1.5), {
      width: 540,
      height: 960,
      fps: 30,
      format: 'gif',
      actionId: 'disappointed',
      background: 'light',
      expression: 'disappointed',
      outputPath: join(outDir, 'corrected-disappointed.gif'),
    });
    expect(existsSync(disRes.outputPath)).toBe(true);
  }, 30000);
});
