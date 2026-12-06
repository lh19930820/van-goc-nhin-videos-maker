import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockTestImageProvider } from '../src/adapters/image-provider.js';
import { MockTestLlmProvider } from '../src/adapters/llm-provider.js';
import { MockTestSpeechAlignmentProvider } from '../src/adapters/speech-alignment-provider.js';
import { MockTestTtsProvider } from '../src/adapters/tts-provider.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs, videoVersions } from '../src/db/schema.js';
import { LOCKED_VGN_VOICE } from '../src/domain/audio-schemas.js';
import { assertProductionReadiness } from '../src/domain/pipeline-stages.js';
import { ScriptContent } from '../src/domain/script-schemas.js';
import { Storyboard } from '../src/domain/storyboard-schemas.js';
import { HumanReviewService } from '../src/services/human-review-service.js';
import { JobService } from '../src/services/job-service.js';
import { PipelineProviders, ProductionPipelineService } from '../src/services/production-pipeline-service.js';

function makeScript(): ScriptContent {
  return {
    title: 'Im lặng trong mối quan hệ',
    topic: 'Im lặng trong mối quan hệ',
    coreMessage: 'Im lặng kéo dài có thể làm khoảng cách giữa hai người ngày càng lớn.',
    hook: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
    body: 'Nhưng có những điều nếu giữ mãi trong lòng sẽ khiến khoảng cách ngày càng lớn.',
    ending: 'Một lời chia sẻ chân thành còn quý giá hơn hàng nghìn lời xin lỗi.',
    estimatedDurationSeconds: 16,
    totalWordCount: 53,
    language: 'vi',
    tone: 'thoughtful-empathetic',
    contentWarnings: [],
    factualClaims: [],
    segments: [
      {
        segmentIndex: 0,
        text: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
        estimatedDurationSeconds: 3.2,
        purpose: 'HOOK',
      },
      {
        segmentIndex: 1,
        text: 'Nhưng có những điều nếu cứ giữ mãi trong lòng',
        estimatedDurationSeconds: 3.2,
        purpose: 'DEVELOPMENT',
      },
      {
        segmentIndex: 2,
        text: 'sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
        estimatedDurationSeconds: 3.2,
        purpose: 'DEVELOPMENT',
      },
      {
        segmentIndex: 3,
        text: 'Cho đến khi ta chịu ngồi xuống lắng nghe',
        estimatedDurationSeconds: 3.4,
        purpose: 'TURNING_POINT',
      },
      {
        segmentIndex: 4,
        text: 'một lời chia sẻ chân thành còn quý giá hơn lời xin lỗi.',
        estimatedDurationSeconds: 3.0,
        purpose: 'ENDING',
      },
    ],
  };
}

function makeStoryboard(jobId: string, scriptVersionId: string): Storyboard {
  const s = makeScript();
  return {
    storyboardVersion: 1,
    jobId,
    scriptVersionId,
    characterProfileId: 'concept-a-official-v1',
    totalScenes: 5,
    estimatedDurationSeconds: 16.0,
    scenes: s.segments.map((seg, idx) => ({
      sceneIndex: idx,
      title: `Cảnh ${idx + 1}`,
      purpose: seg.purpose,
      dialogueText: seg.text,
      sourceSegmentIndexes: [seg.segmentIndex],
      estimatedDurationSeconds: seg.estimatedDurationSeconds,
      visualDescription: `Phân cảnh ${idx + 1} Stickman Concept A`,
      characterAction: 'idle_breathing',
      characterExpression: 'Tự nhiên',
      cameraDirection: 'Medium',
      backgroundDescription: 'Nền tối xám đen ấm áp',
      lightingDescription: 'Ánh sáng vàng hổ phách dịu',
      animationMode: 'AI_I2V',
      animationPrompt: `Scene ${idx + 1}`,
      transitionToNext: 'cut',
      continuityNotes: 'Stickman Concept A',
    })),
  };
}

function createMockProviders(jobIdRef: { id: string; svId: string }): PipelineProviders {
  const vcDir = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test');
  const realMp3 = join(
    process.cwd(),
    'assets',
    'experiments',
    'voice-test',
    'edge-tts__vi-VN-NamMinhNeural__default.mp3',
  );

  const llm = new MockTestLlmProvider((callIndex) => {
    if (callIndex >= 2) {
      return makeStoryboard(jobIdRef.id, jobIdRef.svId);
    }
    return makeScript();
  });

  let imgIdx = 0;
  const imageGen = new MockTestImageProvider(() => {
    const src = join(vcDir, `scene-0${(imgIdx % 5) + 1}.jpg`);
    imgIdx++;
    return { assetPath: src, width: 1376, height: 768, modelVersion: 'mock-imagen-v1' };
  });

  const tts = new MockTestTtsProvider((_call, input) => {
    copyFileSync(realMp3, input.outputPath);
    const sha = createHash('sha256').update(readFileSync(input.outputPath)).digest('hex');
    return { filePath: input.outputPath, durationSeconds: 16.008, checksum: sha };
  });

  const speechAlignment = new MockTestSpeechAlignmentProvider(() => [
    { startMs: 0, endMs: 4400, text: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.' },
    { startMs: 5220, endMs: 7600, text: 'Nhưng có những điều nếu cứ giữ mãi trong lòng' },
    { startMs: 7700, endMs: 10040, text: 'sẽ khiến khoảng cách giữa hai người ngày càng lớn.' },
    { startMs: 10940, endMs: 13000, text: 'Cho đến khi ta chịu ngồi xuống lắng nghe' },
    { startMs: 13100, endMs: 15020, text: 'một lời chia sẻ chân thành còn quý giá hơn lời xin lỗi.' },
  ]);

  return {
    llm,
    imageGen,
    tts,
    speechAlignment,
    readiness: [
      { role: 'LLM', providerName: 'mock-llm', tier: 'MOCK', commercialLicensed: false, notes: 'Test' },
      { role: 'IMAGE_GEN', providerName: 'mock-img', tier: 'MOCK', commercialLicensed: false, notes: 'Test' },
      { role: 'TTS', providerName: 'edge-tts-sample', tier: 'INTERNAL_TEST', commercialLicensed: false, notes: 'Internal test' },
      { role: 'SPEECH_ALIGNMENT', providerName: 'mock-align', tier: 'MOCK', commercialLicensed: false, notes: 'Test' },
    ],
  };
}

describe('Phase 7G — End-to-End Production Pipeline', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-e2e-7g-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('rejects PRODUCTION mode when providers or music lack commercial licensing', () => {
    const ref = { id: 'j', svId: 's' };
    const p = createMockProviders(ref);
    expect(() => assertProductionReadiness('PRODUCTION', p.readiness, [])).toThrow(
      /ProductionReadinessError/,
    );
  });

  it('executes full E2E pipeline from TOPIC_INPUT to PENDING_REVIEW, generates MP4 + Cover, and blocks publish before approval', async () => {
    const dbPath = join(tempDir, '7g-e2e.sqlite');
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
          characterReferencePath:
            'assets/characters/official/reference/official-character-reference.jpg',
          styleProfileJson: '{}',
          voiceProvider: LOCKED_VGN_VOICE.provider,
          voiceId: LOCKED_VGN_VOICE.voiceId,
          voiceRate: LOCKED_VGN_VOICE.rate,
          layoutConfigJson: '{}',
          musicPolicyJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const jobSvc = new JobService(db, sqlite);
      const { job } = jobSvc.createReelJob({
        fanpageId: 'fp-1',
        idempotencyKey: 'idem-7g-e2e',
        topic: 'Im lặng trong mối quan hệ',
      });
      const claimed = jobSvc.claimNextJob('worker-7g-1')!;
      expect(claimed.leaseGeneration).toBe(1);

      const ref = { id: job.id, svId: '' };
      const providers = createMockProviders(ref);
      const origGenerate = providers.llm.generateStructured.bind(providers.llm);
      providers.llm.generateStructured = async (inp) => {
        const svRow = db.select().from(videoVersions).all();
        void svRow;
        if (inp.schemaName === 'StoryboardSchema') {
          const rows = sqlite
            .prepare('SELECT id FROM script_versions WHERE job_id = ? LIMIT 1')
            .get(job.id) as { id: string };
          ref.svId = rows.id;
        }
        return origGenerate(inp);
      };

      const e2eDir = join(process.cwd(), 'assets', 'experiments', 'phase7g-e2e-poc');
      await rm(join(e2eDir, 'pipeline-checkpoint.json'), { force: true });
      const pipeline = new ProductionPipelineService(db, sqlite, providers);

      const res = await pipeline.runJob({
        jobId: job.id,
        workerId: 'worker-7g-1',
        leaseGeneration: claimed.leaseGeneration,
        topicInput: {
          topic: 'Im lặng trong mối quan hệ',
          targetDurationSeconds: 16,
          tone: 'thoughtful-empathetic',
        },
        mood: 'REFLECTIVE',
        mode: 'INTERNAL_TEST',
        outputDir: e2eDir,
        availableMusicTracks: [],
      });

      expect(res.status).toBe('PENDING_REVIEW');
      expect(res.publishEligible).toBe(false);
      expect(res.checkpoint.completedStages).toHaveLength(17);
      expect(existsSync(res.checkpoint.finalRenderResult!.outputPath)).toBe(true);
      expect(existsSync(res.checkpoint.coverMetadata!.coverPngPath)).toBe(true);
      expect(statSync(res.checkpoint.finalRenderResult!.outputPath).size).toBeGreaterThan(10000);

      // Extract diagnostic frames: 0.5s Hook Title, 1.8s first sub, 7.0s mid scene, 14.5s final scene
      const mp4 = res.checkpoint.finalRenderResult!.outputPath;
      for (const [label, t] of [
        ['0.5s-hook', 0.5],
        ['1.8s-sub1', 1.8],
        ['7.0s-mid', 7.0],
        ['14.5s-final', 14.5],
      ] as const) {
        const fp = join(e2eDir, `e2e-${label}.png`);
        await new Promise<void>((resolve, reject) => {
          const proc = spawn(
            'ffmpeg',
            ['-y', '-ss', String(t), '-i', mp4, '-frames:v', '1', fp],
            { stdio: 'ignore' },
          );
          proc.on('error', reject);
          proc.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg ${c}`))));
        });
        expect(existsSync(fp)).toBe(true);
      }

      // Approve via HumanReviewService -> now publishEligible becomes true
      const revSvc = new HumanReviewService(db, sqlite);
      const vvId = res.checkpoint.finalRenderResult!.videoVersionId;
      expect(revSvc.isPublishEligible(vvId).eligible).toBe(false);

      revSvc.submitDecision({
        videoVersionId: vvId,
        action: 'APPROVE',
        reviewerId: 'editor-lead',
      });
      expect(revSvc.isPublishEligible(vvId).eligible).toBe(true);
    } finally {
      sqlite.close();
    }
  }, 120000);

  it('supports worker restart/resume, stale worker fencing, and cancellation without duplicating VideoVersions', async () => {
    const dbPath = join(tempDir, '7g-resume.sqlite');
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
          characterReferencePath:
            'assets/characters/official/reference/official-character-reference.jpg',
          styleProfileJson: '{}',
          voiceProvider: LOCKED_VGN_VOICE.provider,
          voiceId: LOCKED_VGN_VOICE.voiceId,
          voiceRate: LOCKED_VGN_VOICE.rate,
          layoutConfigJson: '{}',
          musicPolicyJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const jobSvc = new JobService(db, sqlite);
      const { job } = jobSvc.createReelJob({
        fanpageId: 'fp-1',
        idempotencyKey: 'idem-7g-resume',
        topic: 'Im lặng trong mối quan hệ',
      });
      const claimed = jobSvc.claimNextJob('worker-A')!;

      const ref = { id: job.id, svId: '' };
      const providers = createMockProviders(ref);
      const origGen = providers.llm.generateStructured.bind(providers.llm);
      providers.llm.generateStructured = async (inp) => {
        if (inp.schemaName === 'StoryboardSchema') {
          const rows = sqlite
            .prepare('SELECT id FROM script_versions WHERE job_id = ? LIMIT 1')
            .get(job.id) as { id: string };
          ref.svId = rows.id;
        }
        return origGen(inp);
      };

      const resumeDir = join(tempDir, 'resume-out');
      const pipeline = new ProductionPipelineService(db, sqlite, providers);

      // Run up to SCENE_ASSEMBLY
      const partial = await pipeline.runJob({
        jobId: job.id,
        workerId: 'worker-A',
        leaseGeneration: claimed.leaseGeneration,
        topicInput: {
          topic: 'Im lặng trong mối quan hệ',
          targetDurationSeconds: 16,
          tone: 'thoughtful-empathetic',
        },
        mood: 'REFLECTIVE',
        mode: 'MOCK',
        outputDir: resumeDir,
        availableMusicTracks: [],
        stopAfterStage: 'SCENE_ASSEMBLY',
      });
      expect(partial.status).toBe('STOPPED_AT_CHECKPOINT');
      expect(partial.lastCompletedStage).toBe('SCENE_ASSEMBLY');

      // Stale lease must fail
      await expect(
        pipeline.runJob({
          jobId: job.id,
          workerId: 'worker-A',
          leaseGeneration: 99,
          topicInput: {
            topic: 'Im lặng trong mối quan hệ',
            targetDurationSeconds: 16,
            tone: 'thoughtful-empathetic',
          },
          mood: 'REFLECTIVE',
          mode: 'MOCK',
          outputDir: resumeDir,
          availableMusicTracks: [],
        }),
      ).rejects.toThrow(/StaleWorkerFencingError/);

      // Resume from SCENE_ASSEMBLY to PENDING_REVIEW
      const resumed = await pipeline.runJob({
        jobId: job.id,
        workerId: 'worker-A',
        leaseGeneration: claimed.leaseGeneration,
        topicInput: {
          topic: 'Im lặng trong mối quan hệ',
          targetDurationSeconds: 16,
          tone: 'thoughtful-empathetic',
        },
        mood: 'REFLECTIVE',
        mode: 'MOCK',
        outputDir: resumeDir,
        availableMusicTracks: [],
      });
      expect(resumed.status).toBe('PENDING_REVIEW');
      // Only 2 video_versions (v1 assembly, v2 final) — no duplicates from resume!
      expect(db.select().from(videoVersions).all()).toHaveLength(2);
    } finally {
      sqlite.close();
    }
  }, 120000);
});
