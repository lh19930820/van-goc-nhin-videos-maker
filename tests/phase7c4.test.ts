import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs, reelJobs, sceneRecords, scriptVersions } from '../src/db/schema.js';
import { auditAnimationAssetCoverage } from '../src/domain/asset-coverage.js';
import { Storyboard } from '../src/domain/storyboard-schemas.js';
import { SceneQualityValidator } from '../src/engine/scene-quality-validator.js';
import { TimelineBuilder } from '../src/engine/timeline-builder.js';
import { VideoOutputValidator } from '../src/engine/video-output-validator.js';
import { SceneAssemblyService } from '../src/services/scene-assembly-service.js';

function createBlackMp4(outputPath: string, durationS = 2.0): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `color=c=0x000000:s=1080x1920:r=30:d=${durationS}`,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        outputPath,
      ],
      { stdio: 'ignore' },
    );
    proc.on('error', reject);
    proc.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg black mp4 failed: ${code}`)),
    );
  });
}

function extractFramePng(videoPath: string, timestampS: number, outPng: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      ['-y', '-ss', String(timestampS), '-i', videoPath, '-frames:v', '1', outPng],
      { stdio: 'ignore' },
    );
    proc.on('error', reject);
    proc.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg extract frame failed: ${code}`)),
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
    estimatedDurationSeconds: 12.0,
    scenes: [
      {
        sceneIndex: 1,
        title: 'Mở đầu',
        purpose: 'Hook',
        dialogueText: 'Đôi khi, một lời nói vô tình...',
        sourceSegmentIndexes: [1],
        estimatedDurationSeconds: 2.4,
        visualDescription: 'Đứa trẻ ngồi im lặng.',
        characterAction: 'sitting',
        characterExpression: 'Buồn nhẹ',
        cameraDirection: 'Medium',
        backgroundDescription: 'Phòng tối ấm',
        lightingDescription: 'Đèn vàng ấm',
        animationMode: 'AI_I2V',
        animationPrompt: 'Scene 1',
        transitionToNext: 'cut',
        continuityNotes: 'Stickman Concept A',
      },
      {
        sceneIndex: 2,
        title: 'Tình huống',
        purpose: 'Body',
        dialogueText: '...của cha mẹ có thể khiến con...',
        sourceSegmentIndexes: [2],
        estimatedDurationSeconds: 2.4,
        visualDescription: 'Cha mẹ trách mắng.',
        characterAction: 'pointing',
        characterExpression: 'Cau giận',
        cameraDirection: 'Eye-level',
        backgroundDescription: 'Phòng khách tối giản',
        lightingDescription: 'Đèn trần vàng dịu',
        animationMode: 'AI_I2V',
        animationPrompt: 'Scene 2',
        transitionToNext: 'cut',
        continuityNotes: 'Stickman Concept A',
      },
      {
        sceneIndex: 3,
        title: 'Cảm xúc',
        purpose: 'Body',
        dialogueText: '...tổn thương rất lâu.',
        sourceSegmentIndexes: [3],
        estimatedDurationSeconds: 2.4,
        visualDescription: 'Đứa trẻ ngồi góc phòng.',
        characterAction: 'disappointed',
        characterExpression: 'Buồn bã',
        cameraDirection: 'High angle',
        backgroundDescription: 'Góc phòng tối',
        lightingDescription: 'Ánh sáng khe cửa',
        animationMode: 'AI_I2V',
        animationPrompt: 'Scene 3',
        transitionToNext: 'cut',
        continuityNotes: 'Stickman Concept A',
      },
      {
        sceneIndex: 4,
        title: 'Nhận ra',
        purpose: 'Turning Point',
        dialogueText: 'Cho đến khi cha mẹ chịu ngồi xuống, lắng nghe...',
        sourceSegmentIndexes: [4],
        estimatedDurationSeconds: 2.4,
        visualDescription: 'Cha mẹ ngồi xuống lắng nghe.',
        characterAction: 'thinking',
        characterExpression: 'Đồng cảm',
        cameraDirection: 'Medium close-up',
        backgroundDescription: 'Nền tối ấm',
        lightingDescription: 'Ánh sáng vàng dịu',
        animationMode: 'AI_I2V',
        animationPrompt: 'Scene 4',
        transitionToNext: 'cut',
        continuityNotes: 'Stickman Concept A',
      },
      {
        sceneIndex: 5,
        title: 'Kết thúc',
        purpose: 'Outro',
        dialogueText: '...để hiểu nhau hơn.',
        sourceSegmentIndexes: [5],
        estimatedDurationSeconds: 2.4,
        visualDescription: 'Hai cha con ngồi cạnh nhau.',
        characterAction: 'idle_breathing',
        characterExpression: 'Bình yên',
        cameraDirection: 'Medium wide',
        backgroundDescription: 'Phòng ấm áp',
        lightingDescription: 'Đèn bàn vàng dịu',
        animationMode: 'AI_I2V',
        animationPrompt: 'Scene 5',
        transitionToNext: 'fade_out',
        continuityNotes: 'Stickman Concept A',
      },
    ],
  };
}

describe('Phase 7C.4 — Visual Motion & Scene Quality Hardening', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-qc-7c4-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('audits all 10 AnimationActionIdSchema actions (6 supported, 4 unsupported)', () => {
    const report = auditAnimationAssetCoverage();
    expect(report.totalActions).toBe(10);
    expect(report.supportedCount).toBe(6);
    expect(report.unsupportedCount).toBe(4);
    expect(report.supported.every((s) => s.existsOnDisk)).toBe(true);
    expect(report.unsupported.map((u) => u.actionId)).toEqual([
      'running',
      'head_nod',
      'head_turn',
      'bowing',
    ]);
  });

  it('SceneQualityValidator catches missing assets, unsupported 2D_RIG actions, and short durations', () => {
    const validator = new SceneQualityValidator();
    const builder = new TimelineBuilder();
    const sb = makeStoryboard('job-1', 'sv-1');
    sb.scenes[0]!.animationMode = '2D_RIG';
    sb.scenes[0]!.characterAction = 'running'; // unsupported

    const tl = builder.build(
      sb,
      sb.scenes.map((s) => ({
        sceneIndex: s.sceneIndex,
        durationS: s.sceneIndex === 2 ? 0.5 : s.estimatedDurationSeconds,
        imageAssetPath:
          s.sceneIndex === 3
            ? join(tempDir, 'missing.jpg')
            : join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test', `scene-0${s.sceneIndex}.jpg`),
      })),
    );

    const res = validator.validate(sb, tl);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === 'UNSUPPORTED_ANIMATION_ACTION')).toBe(true);
    expect(res.issues.some((i) => i.code === 'INVALID_SCENE_DURATION')).toBe(true);
    expect(res.issues.some((i) => i.code === 'MISSING_VISUAL_ASSET')).toBe(true);
  });

  it('VideoOutputValidator detects unexpected sustained black frames', async () => {
    const blackMp4 = join(tempDir, 'black.mp4');
    await createBlackMp4(blackMp4, 2.0);

    const builder = new TimelineBuilder();
    const sb = makeStoryboard('job-black', 'sv-black');
    const tl = builder.build(
      sb,
      sb.scenes.map((s) => ({
        sceneIndex: s.sceneIndex,
        durationS: 0.4,
        transitionOut: 'cut',
        imageAssetPath: 'dummy.jpg',
      })),
    );

    const validator = new VideoOutputValidator();
    const res = await validator.validate(blackMp4, tl, { checkBlackFrames: true });
    expect(res.valid).toBe(false);
    expect(res.unexpectedBlackSegments).toBeGreaterThan(0);
  }, 15000);

  it('renders hardened 5-scene PoC MP4 (1080x1920, 30fps, H.264, yuv420p) with 0 black segments and extracts preview frames', async () => {
    const dbPath = join(tempDir, '7c4-poc.sqlite');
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
          characterReferencePath: 'assets/characters/official/reference/official-character-reference.jpg',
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
          id: 'job-7c4-poc',
          fanpageId: 'fp-1',
          idempotencyKey: 'idem-7c4-poc',
          topic: 'Lời nói vô tình',
          status: 'RUNNING',
          currentStage: 'SCENE_ASSEMBLY',
          configSnapshotJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      db.insert(scriptVersions)
        .values({
          id: 'sv-7c4-poc',
          jobId: 'job-7c4-poc',
          version: 1,
          title: 'Lời nói vô tình',
          narrationVi: 'Lời thoại mẫu.',
          subtitleText: 'Lời thoại mẫu.',
          estimatedDurationS: 12.0,
          isApproved: true,
          providerName: 'test',
          promptVersion: 'v1',
          inputHash: 'hash-sv-7c4-poc',
          createdAt: now,
        })
        .run();

      const vcDir = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test');
      const sb = makeStoryboard('job-7c4-poc', 'sv-7c4-poc');

      for (const s of sb.scenes) {
        db.insert(sceneRecords)
          .values({
            id: `sr-7c4-${s.sceneIndex}`,
            jobId: 'job-7c4-poc',
            scriptVersionId: 'sv-7c4-poc',
            sceneIndex: s.sceneIndex,
            narrationSegment: s.dialogueText,
            durationS: s.estimatedDurationSeconds,
            animationMode: s.animationMode,
            imagePrompt: s.animationPrompt,
            imageAssetPath: join(vcDir, `scene-0${s.sceneIndex}.jpg`),
            clipAssetPath: null,
            providerUsed: 'imagen-3',
            status: 'COMPLETED',
            createdAt: now,
            updatedAt: now,
          })
          .run();
      }

      const pocDir = join(process.cwd(), 'assets', 'experiments', 'phase7c4-poc');
      const service = new SceneAssemblyService(db, sqlite);
      const res = await service.assemble({
        jobId: 'job-7c4-poc',
        scriptVersionId: 'sv-7c4-poc',
        storyboardVersionId: 'sb-v1',
        storyboard: sb,
        outputDir: pocDir,
        sceneOverrides: [
          { sceneIndex: 1, cameraMotion: 'zoom_in' },
          { sceneIndex: 2, cameraMotion: 'pan' },
          { sceneIndex: 3, cameraMotion: 'static' },
          { sceneIndex: 4, cameraMotion: 'zoom_out' },
          { sceneIndex: 5, cameraMotion: 'zoom_in', transitionOut: 'fade_out' },
        ],
      });

      const validator = new VideoOutputValidator();
      const blackCheck = await validator.validate(res.outputPath, res.timeline, {
        width: 1080,
        height: 1920,
        fps: 30,
        checkBlackFrames: true,
      });

      expect(blackCheck.valid).toBe(true);
      expect(blackCheck.unexpectedBlackSegments).toBe(0);
      expect(blackCheck.pixelFormat).toBe('yuv420p');
      expect(blackCheck.audioStatus).toBe('NOT_INTEGRATED');

      const sqv = new SceneQualityValidator();
      const sqRes = sqv.validate(sb, res.timeline);
      expect(sqRes.valid).toBe(true);

      const frame1 = join(pocDir, 'preview-scene-1.png');
      const frame3 = join(pocDir, 'preview-scene-3.png');
      const frame5 = join(pocDir, 'preview-scene-5.png');
      await extractFramePng(res.outputPath, 1.0, frame1);
      await extractFramePng(res.outputPath, 6.0, frame3);
      await extractFramePng(res.outputPath, 10.5, frame5);

      expect(existsSync(frame1)).toBe(true);
      expect(statSync(frame1).size).toBeGreaterThan(1000);
      expect(existsSync(frame3)).toBe(true);
      expect(existsSync(frame5)).toBe(true);
    } finally {
      sqlite.close();
    }
  }, 60000);
});
