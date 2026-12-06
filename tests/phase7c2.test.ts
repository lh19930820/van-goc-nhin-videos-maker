import { existsSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  fanpageConfigs,
  jobEventLogs,
  reelJobs,
  sceneAttempts,
  sceneRecords,
  scriptVersions,
} from '../src/db/schema.js';
import { getAnimationClip } from '../src/domain/animation-clips.js';
import {
  AnimationClipSchema,
  CONCEPT_A_RIG_DEFINITION,
  RigDefinitionSchema,
} from '../src/domain/rig-schemas.js';
import { AnimationActionIdSchema, Storyboard } from '../src/domain/storyboard-schemas.js';
import { AnimationEngine, applyEasing, evaluateClipAtTime } from '../src/engine/animation-engine.js';
import { AnimationRenderer } from '../src/engine/animation-renderer.js';
import { RigAnimationService } from '../src/services/rig-animation-service.js';

describe('Phase 7C.2 — 2D Rig Animation Engine', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-rig-7c2-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('RigDefinition', () => {
    it('validates CONCEPT_A_RIG_DEFINITION', () => {
      const parsed = RigDefinitionSchema.parse(CONCEPT_A_RIG_DEFINITION);
      expect(parsed.rigId).toBe('concept-a-rig');
      expect(parsed.headRadius).toBe(56);
      expect(parsed.strokeWidth).toBe(5.5);
      expect(parsed.parts).toHaveLength(7);
    });

    it('rejects circular parent hierarchy', () => {
      const badRig = {
        ...CONCEPT_A_RIG_DEFINITION,
        parts: [
          { id: 'a', parentId: 'b', pivotX: 0, pivotY: 0, length: 50 },
          { id: 'b', parentId: 'a', pivotX: 0, pivotY: 0, length: 50 },
        ],
      };
      expect(() => RigDefinitionSchema.parse(badRig)).toThrow(/Circular/i);
    });

    it('rejects missing parentId', () => {
      const badRig = {
        ...CONCEPT_A_RIG_DEFINITION,
        parts: [{ id: 'a', parentId: 'nonexistent', pivotX: 0, pivotY: 0, length: 50 }],
      };
      expect(() => RigDefinitionSchema.parse(badRig)).toThrow(/missing parent/i);
    });
  });

  describe('AnimationClip library', () => {
    it('provides valid clips for all 10 AnimationActionIdSchema actions', () => {
      for (const actionId of AnimationActionIdSchema.options) {
        const clip = getAnimationClip(actionId);
        const parsed = AnimationClipSchema.parse(clip);
        expect(parsed.actionId).toBe(actionId);
        expect(parsed.keyframes[0]!.timeSeconds).toBe(0);
        expect(parsed.keyframes[parsed.keyframes.length - 1]!.timeSeconds).toBe(parsed.durationSeconds);
      }
    });

    it('rejects non-monotonic keyframe timestamps', () => {
      const clip = getAnimationClip('walking');
      const badClip = {
        ...clip,
        keyframes: [clip.keyframes[0]!, clip.keyframes[2]!, clip.keyframes[1]!, clip.keyframes[4]!],
      };
      expect(() => AnimationClipSchema.parse(badClip)).toThrow();
    });
  });

  describe('Interpolation & Easing', () => {
    it('computes all 4 easing curves accurately', () => {
      expect(applyEasing(0, 'linear')).toBe(0);
      expect(applyEasing(0.5, 'linear')).toBe(0.5);
      expect(applyEasing(1, 'linear')).toBe(1);

      expect(applyEasing(0.5, 'easeIn')).toBeCloseTo(0.25, 5);
      expect(applyEasing(0.5, 'easeOut')).toBeCloseTo(0.75, 5);
      expect(applyEasing(0.5, 'easeInOut')).toBeCloseTo(0.5, 5);
      expect(applyEasing(0.25, 'easeInOut')).toBeCloseTo(0.125, 5);
    });

    it('clamps boundary times in evaluateClipAtTime', () => {
      const clip = getAnimationClip('head_nod');
      const atNeg = evaluateClipAtTime(CONCEPT_A_RIG_DEFINITION, clip, -1);
      expect(atNeg.timeSeconds).toBe(0);

      const atOver = evaluateClipAtTime(CONCEPT_A_RIG_DEFINITION, clip, 99);
      expect(atOver.timeSeconds).toBe(clip.durationSeconds);
    });
  });

  describe('AnimationEngine', () => {
    it('evaluates 30fps frames with looping', () => {
      const engine = new AnimationEngine();
      engine.loadRig(CONCEPT_A_RIG_DEFINITION);
      engine.loadClip(getAnimationClip('idle_breathing')); // durationS = 2.0, loop = true

      const frames = engine.evaluateFrames(30, 4.0);
      expect(frames).toHaveLength(120);
      expect(frames[0]!.frameIndex).toBe(0);
      expect(frames[119]!.frameIndex).toBe(119);
    });
  });

  describe('AnimationRenderer & Visual PoC', () => {
    it('renders 9:16 GIF and MP4 previews to assets/experiments/rig-poc', async () => {
      const engine = new AnimationEngine();
      const renderer = new AnimationRenderer();
      engine.loadRig(CONCEPT_A_RIG_DEFINITION);

      const pocDir = join(process.cwd(), 'assets', 'experiments', 'rig-poc');

      engine.loadClip(getAnimationClip('idle_breathing'));
      const idleFrames = engine.evaluateFrames(30, 2.0);
      const gifRes = await renderer.renderToFile(CONCEPT_A_RIG_DEFINITION, idleFrames, {
        width: 540,
        height: 960,
        fps: 30,
        format: 'gif',
        outputPath: join(pocDir, 'idle_breathing.gif'),
      });
      expect(existsSync(gifRes.outputPath)).toBe(true);
      expect(statSync(gifRes.outputPath).size).toBeGreaterThan(1000);
      expect(gifRes.checksumSha256).toHaveLength(64);

      engine.loadClip(getAnimationClip('walking'));
      const walkFrames = engine.evaluateFrames(30, 2.0);
      const mp4Res = await renderer.renderToFile(CONCEPT_A_RIG_DEFINITION, walkFrames, {
        width: 540,
        height: 960,
        fps: 30,
        format: 'mp4',
        outputPath: join(pocDir, 'walking.mp4'),
      });
      expect(existsSync(mp4Res.outputPath)).toBe(true);
      expect(statSync(mp4Res.outputPath).size).toBeGreaterThan(1000);
      expect(mp4Res.checksumSha256).toHaveLength(64);
    }, 30000);
  });

  describe('RigAnimationService & SQLite Persistence', () => {
    it('animates RIG_2D scenes, skips AI_I2V, persists to SQLite, and deduplicates retries', async () => {
      const dbPath = join(tempDir, 'rig-test.sqlite');
      const { db, sqlite } = createDatabase(dbPath);
      runMigrations(sqlite);
      try {

      const now = new Date().toISOString();
      db.insert(fanpageConfigs)
        .values({
          id: 'fp-1',
          slug: 'van-goc-nhin',
          brandName: 'Vạn Góc Nhìn',
          slogan: 'Một thế giới, muôn cách nhìn.',
          characterReferencePath: 'official-character-reference.jpg',
          styleProfileJson: '{}',
          voiceProvider: 'edge-tts',
          voiceId: 'vi-VN-HoaiMyNeural',
          voiceRate: '+0%',
          layoutConfigJson: '{}',
          musicPolicyJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      db.insert(reelJobs)
        .values({
          id: 'job-7c2-1',
          fanpageId: 'fp-1',
          idempotencyKey: 'idem-7c2-1',
          topic: 'Lắng nghe',
          status: 'RUNNING',
          currentStage: 'VISUAL_ANIMATION',
          configSnapshotJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      db.insert(scriptVersions)
        .values({
          id: 'sv-7c2-1',
          jobId: 'job-7c2-1',
          version: 1,
          title: 'Lắng nghe',
          narrationVi: 'Đôi khi chúng ta chỉ cần dừng lại. Và bước tiếp.',
          subtitleText: 'Đôi khi chúng ta chỉ cần dừng lại. Và bước tiếp.',
          estimatedDurationS: 24,
          providerName: 'test',
          promptVersion: 'v1',
          inputHash: 'hash-sv-1',
          createdAt: now,
        })
        .run();

      const storyboard: Storyboard = {
        storyboardVersion: 1,
        jobId: 'job-7c2-1',
        scriptVersionId: 'sv-7c2-1',
        characterProfileId: 'concept-a-official-v1',
        totalScenes: 5,
        estimatedDurationSeconds: 4.5,
        scenes: [
          {
            sceneIndex: 1,
            title: 'Dừng lại',
            animationMode: '2D_RIG',
            purpose: 'Hook',
            dialogueText: 'Đôi khi chúng ta chỉ cần dừng lại.',
            sourceSegmentIndexes: [1],
            estimatedDurationSeconds: 2.0,
            visualDescription: 'Stickman stands calmly.',
            characterAction: 'idle_breathing',
            characterExpression: 'Calm',
            cameraDirection: 'Medium',
            backgroundDescription: 'Minimalist warm room',
            lightingDescription: 'Warm amber light',
            animationPrompt: 'Minimalist stickman standing',
            transitionToNext: 'cut',
            continuityNotes: 'Keep Concept A',
          },
          {
            sceneIndex: 2,
            title: 'Bước tiếp',
            animationMode: 'AI_I2V',
            purpose: 'Body',
            dialogueText: 'Và bước tiếp.',
            sourceSegmentIndexes: [2],
            estimatedDurationSeconds: 2.5,
            visualDescription: 'Complex cinematic shot.',
            characterAction: 'walking',
            characterExpression: 'Determined',
            cameraDirection: 'Wide',
            backgroundDescription: 'City street',
            lightingDescription: 'Soft daylight',
            animationPrompt: 'Minimalist stickman walking',
            transitionToNext: 'fade',
            continuityNotes: 'Keep Concept A',
          },
        ],
      };

      const service = new RigAnimationService(db, sqlite);
      const outDir = join(tempDir, 'clips');

      const first = await service.animateStoryboard('job-7c2-1', 'sv-7c2-1', storyboard, outDir, 'mp4');
      expect(first.animatedScenes).toHaveLength(1);
      expect(first.skippedScenes).toEqual([2]);
      expect(first.animatedScenes[0]!.deduplicated).toBe(false);
      expect(existsSync(first.animatedScenes[0]!.clipAssetPath)).toBe(true);

      const savedScenes = db.select().from(sceneRecords).all();
      expect(savedScenes).toHaveLength(1);
      expect(savedScenes[0]!.status).toBe('COMPLETED');
      expect(savedScenes[0]!.providerUsed).toBe('RIG_2D_ENGINE_V1');

      const savedAttempts = db.select().from(sceneAttempts).all();
      expect(savedAttempts).toHaveLength(1);

      const savedEvents = db.select().from(jobEventLogs).all();
      expect(savedEvents).toHaveLength(1);
      expect(savedEvents[0]!.stage).toBe('VISUAL_ANIMATION');

      // Retry should deduplicate
      const second = await service.animateStoryboard('job-7c2-1', 'sv-7c2-1', storyboard, outDir, 'mp4');
      expect(second.animatedScenes).toHaveLength(1);
      expect(second.animatedScenes[0]!.deduplicated).toBe(true);
      expect(second.animatedScenes[0]!.checksumSha256).toBe(first.animatedScenes[0]!.checksumSha256);
      expect(db.select().from(sceneAttempts).all()).toHaveLength(1);

      } finally {
        sqlite.close();
      }
    }, 30000);
  });
});
