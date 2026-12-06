import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  fanpageConfigs,
  reelJobs,
  sceneRecords,
  scriptVersions,
  videoVersions,
} from '../src/db/schema.js';
import { getAnimationClip } from '../src/domain/animation-clips.js';
import { CONCEPT_A_RIG_DEFINITION } from '../src/domain/rig-schemas.js';
import { Storyboard } from '../src/domain/storyboard-schemas.js';
import { AnimationEngine } from '../src/engine/animation-engine.js';
import { AnimationRenderer } from '../src/engine/animation-renderer.js';
import { TimelineBuilder } from '../src/engine/timeline-builder.js';
import { VideoComposer } from '../src/engine/video-composer.js';
import { VideoOutputValidator } from '../src/engine/video-output-validator.js';
import { SceneAssemblyService } from '../src/services/scene-assembly-service.js';

function createTestPng(outputPath: string, color: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      ['-y', '-f', 'lavfi', '-i', `color=c=${color}:s=540x960:d=0.1`, '-frames:v', '1', outputPath],
      { stdio: 'ignore' },
    );
    proc.on('error', reject);
    proc.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg png failed: ${code}`)),
    );
  });
}

function makeStoryboard(jobId: string, scriptVersionId: string): Storyboard {
  return {
    storyboardVersion: 1,
    jobId,
    scriptVersionId,
    characterProfileId: 'concept-a-official-v1',
    totalScenes: 5,
    estimatedDurationSeconds: 10.0,
    scenes: [1, 2, 3, 4, 5].map((idx) => ({
      sceneIndex: idx,
      title: `Scene ${idx}`,
      purpose: idx === 1 ? 'Hook' : idx === 5 ? 'Outro' : 'Body',
      dialogueText: `Lời thoại phân cảnh ${idx}.`,
      sourceSegmentIndexes: [idx],
      estimatedDurationSeconds: 2.0,
      visualDescription: `Visual description for scene ${idx}.`,
      characterAction: idx % 2 === 0 ? 'walking' : 'idle_breathing',
      characterExpression: 'Calm',
      cameraDirection: 'Medium',
      backgroundDescription: 'Minimalist dark charcoal room',
      lightingDescription: 'Soft warm amber light',
      animationMode: '2D_RIG',
      animationPrompt: `Minimalist stickman scene ${idx}`,
      transitionToNext: idx === 5 ? 'fade_out' : 'cut',
      continuityNotes: 'Keep Concept A',
    })),
  };
}

describe('Phase 7C.3 — Scene Assembly Engine', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-asm-7c3-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('TimelineBuilder', () => {
    it('builds continuous timeline with exact start/end times and totalDuration', () => {
      const builder = new TimelineBuilder();
      const sb = makeStoryboard('job-1', 'sv-1');
      const tl = builder.build(
        sb,
        [1, 2, 3, 4, 5].map((idx) => ({
          sceneIndex: idx,
          durationS: 2.0,
          imageAssetPath: `img-${idx}.png`,
        })),
      );

      expect(tl.totalDuration).toBe(10.0);
      expect(tl.scenes).toHaveLength(5);
      expect(tl.scenes[0]!.startTime).toBe(0);
      expect(tl.scenes[0]!.endTime).toBe(2.0);
      expect(tl.scenes[4]!.startTime).toBe(8.0);
      expect(tl.scenes[4]!.endTime).toBe(10.0);
    });

    it('detects gaps and overlaps during validate()', () => {
      const builder = new TimelineBuilder();
      const sb = makeStoryboard('job-1', 'sv-1');
      const tl = builder.build(
        sb,
        [1, 2, 3, 4, 5].map((idx) => ({
          sceneIndex: idx,
          durationS: 2.0,
          imageAssetPath: `img-${idx}.png`,
        })),
      );

      tl.scenes[1]!.startTime = 2.5; // gap
      expect(() => builder.validate(tl)).toThrow(/Gap or overlap/i);
    });

    it('rejects invalid duration <= 0', () => {
      const builder = new TimelineBuilder();
      const sb = makeStoryboard('job-1', 'sv-1');
      expect(() =>
        builder.build(
          sb,
          [1, 2, 3, 4, 5].map((idx) => ({
            sceneIndex: idx,
            durationS: idx === 3 ? 0 : 2.0,
            imageAssetPath: `img-${idx}.png`,
          })),
        ),
      ).toThrow(/Invalid duration/i);
    });
  });

  describe('SceneAssemblyService, VideoOutputValidator & 5-Scene MP4 PoC', () => {
    it('assembles a real 5-scene 1080x1920 30fps H.264 MP4, persists VideoVersion, deduplicates, and regenerates', async () => {
      const dbPath = join(tempDir, 'asm-test.sqlite');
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
            id: 'job-7c3-1',
            fanpageId: 'fp-1',
            idempotencyKey: 'idem-7c3-1',
            topic: 'Lắng nghe',
            status: 'RUNNING',
            currentStage: 'SCENE_ASSEMBLY',
            configSnapshotJson: '{}',
            createdAt: now,
            updatedAt: now,
          })
          .run();

        db.insert(scriptVersions)
          .values({
            id: 'sv-7c3-1',
            jobId: 'job-7c3-1',
            version: 1,
            title: 'Lắng nghe',
            narrationVi: 'Lời thoại mẫu.',
            subtitleText: 'Lời thoại mẫu.',
            estimatedDurationS: 10.0,
            isApproved: true,
            providerName: 'test',
            promptVersion: 'v1',
            inputHash: 'hash-sv-7c3-1',
            createdAt: now,
          })
          .run();

        const vcDir = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test');
        for (let idx = 1; idx <= 5; idx++) {
          db.insert(sceneRecords)
            .values({
              id: `sr-7c3-${idx}`,
              jobId: 'job-7c3-1',
              scriptVersionId: 'sv-7c3-1',
              sceneIndex: idx,
              narrationSegment: `Lời thoại phân cảnh ${idx}.`,
              durationS: 2.0,
              animationMode: 'AI_I2V',
              imagePrompt: `Prompt ${idx}`,
              imageAssetPath: join(vcDir, `scene-0${idx}.jpg`),
              clipAssetPath: null,
              providerUsed: 'imagen-3',
              status: 'COMPLETED',
              createdAt: now,
              updatedAt: now,
            })
            .run();
        }

        const service = new SceneAssemblyService(db, sqlite);
        const sb = makeStoryboard('job-7c3-1', 'sv-7c3-1');
        const outDir = join(process.cwd(), 'assets', 'experiments', 'assembly-poc');

        const res1 = await service.assemble({
          jobId: 'job-7c3-1',
          scriptVersionId: 'sv-7c3-1',
          storyboardVersionId: 'sb-v1',
          storyboard: sb,
          outputDir: outDir,
          sceneOverrides: [
            { sceneIndex: 1, cameraMotion: 'zoom_in' },
            { sceneIndex: 2, cameraMotion: 'pan' },
            { sceneIndex: 3, cameraMotion: 'static' },
            { sceneIndex: 4, cameraMotion: 'zoom_out' },
            { sceneIndex: 5, cameraMotion: 'zoom_in', transitionOut: 'fade_out' },
          ],
        });

        expect(res1.deduplicated).toBe(false);
        expect(res1.assemblyVersion).toBe(1);
        expect(existsSync(res1.outputPath)).toBe(true);
        expect(res1.validation.valid).toBe(true);
        expect(res1.validation.width).toBe(1080);
        expect(res1.validation.height).toBe(1920);
        expect(res1.validation.fps).toBe(30);
        expect(res1.validation.codec).toBe('h264');
        expect(res1.validation.pixelFormat).toBe('yuv420p');
        expect(res1.validation.audioStatus).toBe('NOT_INTEGRATED');
        expect(res1.validation.durationS).toBeGreaterThan(9.5);

        // Retry should deduplicate
        const res2 = await service.assemble({
          jobId: 'job-7c3-1',
          scriptVersionId: 'sv-7c3-1',
          storyboardVersionId: 'sb-v1',
          storyboard: sb,
          outputDir: outDir,
          sceneOverrides: [
            { sceneIndex: 1, cameraMotion: 'zoom_in' },
            { sceneIndex: 2, cameraMotion: 'pan' },
            { sceneIndex: 3, cameraMotion: 'static' },
            { sceneIndex: 4, cameraMotion: 'zoom_out' },
            { sceneIndex: 5, cameraMotion: 'zoom_in', transitionOut: 'fade_out' },
          ],
        });
        expect(res2.deduplicated).toBe(true);
        expect(res2.videoVersionId).toBe(res1.videoVersionId);

        // forceRegenerate creates v2 without overwriting v1
        const res3 = await service.assemble({
          jobId: 'job-7c3-1',
          scriptVersionId: 'sv-7c3-1',
          storyboardVersionId: 'sb-v1',
          storyboard: sb,
          outputDir: outDir,
          forceRegenerate: true,
        });
        expect(res3.deduplicated).toBe(false);
        expect(res3.assemblyVersion).toBe(2);
        expect(existsSync(res1.outputPath)).toBe(true);
        expect(existsSync(res3.outputPath)).toBe(true);

        const allVersions = db.select().from(videoVersions).all();
        expect(allVersions).toHaveLength(2);

        // Validator rejects wrong resolution
        const validator = new VideoOutputValidator();
        const badRes = await validator.validate(res1.outputPath, res1.timeline, {
          width: 720,
          height: 1280,
        });
        expect(badRes.valid).toBe(false);
        expect(badRes.errors.some((e) => e.includes('Resolution mismatch'))).toBe(true);

        // Rejects non-locked characterProfileId
        await expect(
          service.assemble({
            jobId: 'job-7c3-1',
            scriptVersionId: 'sv-7c3-1',
            storyboardVersionId: 'sb-v1',
            storyboard: { ...sb, characterProfileId: 'unknown-profile' },
            outputDir: outDir,
          }),
        ).rejects.toThrow(/does not match locked/i);

        // Rejects stale worker fencing token
        await expect(
          service.assemble({
            jobId: 'job-7c3-1',
            scriptVersionId: 'sv-7c3-1',
            storyboardVersionId: 'sb-v1',
            storyboard: sb,
            outputDir: outDir,
            workerId: 'stale-worker',
            leaseGeneration: 99,
          }),
        ).rejects.toThrow(/StaleWorkerFencingError/i);

        // Rejects checksum mismatch
        await expect(
          service.assemble({
            jobId: 'job-7c3-1',
            scriptVersionId: 'sv-7c3-1',
            storyboardVersionId: 'sb-v1',
            storyboard: sb,
            outputDir: outDir,
            sceneOverrides: [
              { sceneIndex: 1, expectedImageChecksumSha256: '0'.repeat(64) },
            ],
          }),
        ).rejects.toThrow(/checksum mismatch/i);

        // VideoComposer fails cleanly on missing intermediate
        const composer = new VideoComposer();
        await expect(
          composer.compose(
            [{ sceneIndex: 1, intermediatePath: join(tempDir, 'nonexistent.mp4'), durationS: 2.0 }],
            { outputPath: join(tempDir, 'fail.mp4'), tempDir },
          ),
        ).rejects.toThrow(/ffmpeg compose exited/i);
      } finally {
        sqlite.close();
      }
    }, 120000);
  });
});
