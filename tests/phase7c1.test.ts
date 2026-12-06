import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { MockTestImageProvider } from '../src/adapters/image-provider.js';
import { MockTestLlmProvider } from '../src/adapters/llm-provider.js';
import { ImageQualityValidator } from '../src/domain/image-quality-validator.js';
import { VGN_IMAGE_PROMPT_VERSION } from '../src/domain/image-schemas.js';
import { ScriptContent } from '../src/domain/script-schemas.js';
import { OFFICIAL_CONCEPT_A_PROFILE, Storyboard } from '../src/domain/storyboard-schemas.js';
import { ProviderError } from '../src/ports/providers.js';
import { ImagePromptBuilder } from '../src/prompts/vgn-image-prompt.js';
import { computeFileSha256, ImageGenerationService } from '../src/services/image-generation-service.js';
import { JobService } from '../src/services/job-service.js';
import { ScriptService } from '../src/services/script-service.js';
import { StoryboardService } from '../src/services/storyboard-service.js';

const REAL_SCENE_01 = resolve('assets/experiments/visual-consistency-test/scene-01.jpg');

function makeScript(): ScriptContent {
  return {
    title: 'Im Lặng Không Phải Lúc Nào Cũng Tốt',
    topic: 'Im lặng trong mối quan hệ',
    coreMessage: 'Chia sẻ chân thành giúp thu hẹp khoảng cách.',
    hook: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
    body: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng, sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
    ending: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
    estimatedDurationSeconds: 24,
    totalWordCount: 54,
    language: 'vi',
    tone: 'thoughtful-empathetic',
    contentWarnings: [],
    factualClaims: [],
    segments: [
      { segmentIndex: 0, text: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.', estimatedDurationSeconds: 5, purpose: 'HOOK' },
      { segmentIndex: 1, text: 'Nhưng có những điều,', estimatedDurationSeconds: 4, purpose: 'DEVELOPMENT' },
      { segmentIndex: 2, text: 'nếu cứ giữ mãi trong lòng,', estimatedDurationSeconds: 4, purpose: 'DEVELOPMENT' },
      { segmentIndex: 3, text: 'sẽ khiến khoảng cách giữa hai người ngày càng lớn.', estimatedDurationSeconds: 5, purpose: 'TURNING_POINT' },
      { segmentIndex: 4, text: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.', estimatedDurationSeconds: 6, purpose: 'ENDING' }
    ]
  };
}

function makeStoryboard(jobId: string, scriptVersionId: string): Storyboard {
  const s = makeScript();
  return {
    storyboardVersion: 1,
    jobId,
    scriptVersionId,
    characterProfileId: OFFICIAL_CONCEPT_A_PROFILE.id,
    totalScenes: 5,
    estimatedDurationSeconds: 24,
    scenes: s.segments.map((seg, idx) => ({
      sceneIndex: idx,
      title: `Cảnh ${idx + 1}`,
      purpose: seg.purpose,
      dialogueText: seg.text,
      sourceSegmentIndexes: [seg.segmentIndex],
      estimatedDurationSeconds: seg.estimatedDurationSeconds,
      visualDescription: `Stickman Concept A trong phòng tối, cảnh ${idx + 1}`,
      characterAction: 'thinking',
      characterExpression: 'suy tư',
      cameraDirection: 'Medium shot',
      backgroundDescription: 'Phòng tối xám đen',
      lightingDescription: 'Ánh sáng vàng ấm nhẹ',
      animationMode: '2D_RIG',
      animationPrompt: 'Chuyển động nhẹ nhàng',
      transitionToNext: 'fade',
      continuityNotes: 'Giữ nguyên đầu tròn Concept A'
    }))
  };
}

describe('Phase 7C.1 — Image Generation & Character Consistency', () => {
  let dir: string;
  let ctx: ReturnType<typeof createDatabase>;
  let jobId: string;
  let scriptVersionId: string;
  let storyboard: Storyboard;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vgn-7c1-'));
    ctx = createDatabase(join(dir, 'test.db'));
    runMigrations(ctx.sqlite);
    const jobSvc = new JobService(ctx.db, ctx.sqlite);
    const fp = jobSvc.createFanpageConfig({
      slug: 'vgn-7c1',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      characterReferencePath: OFFICIAL_CONCEPT_A_PROFILE.referenceImagePath,
      styleProfile: {},
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-NamMinhNeural',
      voiceRate: '0%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: { requireCommercialLicense: true }
    });
    jobId = jobSvc.createReelJob({ fanpageId: fp.id, idempotencyKey: 'k-7c1', topic: 'Im lặng' }).job.id;

    const scriptSvc = new ScriptService(ctx.db, ctx.sqlite, new MockTestLlmProvider(() => makeScript()));
    const sv = (await scriptSvc.generateScript(jobId, { topic: 'Im lặng', targetDurationSeconds: 24, tone: 't' }))
      .scriptVersion;
    scriptVersionId = scriptSvc.approveScriptVersion(sv.id).id;

    const sbSvc = new StoryboardService(
      ctx.db,
      ctx.sqlite,
      new MockTestLlmProvider(() => makeStoryboard(jobId, scriptVersionId))
    );
    storyboard = (await sbSvc.generateStoryboard(jobId, scriptVersionId)).storyboard;
  });

  afterEach(() => {
    ctx.sqlite.close();
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // ignore Windows temp lock
    }
  });

  it('1. ImagePromptBuilder builds v1.0 prompt & Character Reference SHA-256 is real', () => {
    const builder = new ImagePromptBuilder();
    const built = builder.build(storyboard.scenes[0]!, OFFICIAL_CONCEPT_A_PROFILE);
    expect(built.promptVersion).toBe(VGN_IMAGE_PROMPT_VERSION);
    expect(built.prompt).toContain('Stickman Concept A');

    const refHash = computeFileSha256(OFFICIAL_CONCEPT_A_PROFILE.referenceImagePath);
    expect(refHash).toHaveLength(64);
    expect(() => computeFileSha256(join(dir, 'missing.jpg'))).toThrow(/Missing reference file/);
  });

  it('2. ImageQualityValidator validates real image with ffprobe, rejects empty/wrong aspect, and marks visual PENDING_HUMAN_REVIEW', async () => {
    const validator = new ImageQualityValidator();
    const tech = await validator.validateTechnical(REAL_SCENE_01, { expectedAspectRatio: 16 / 9 });
    expect(tech.valid).toBe(true);
    expect(tech.width).toBeGreaterThan(0);

    const emptyPath = join(dir, 'empty.png');
    writeFileSync(emptyPath, '');
    await expect(validator.validateTechnical(emptyPath)).rejects.toThrow(/empty/);
    await expect(validator.validateTechnical(REAL_SCENE_01, { expectedAspectRatio: 9 / 16 })).rejects.toThrow(
      /Aspect ratio/
    );
    expect(validator.evaluateVisual().status).toBe('PENDING_HUMAN_REVIEW');
  });

  it('3. ImageGenerationService generates 5 scene images, retries transient error, deduplicates, and persists to SQLite', async () => {
    let idx = 0;
    const mockImg = new MockTestImageProvider((callIdx, input) => {
      if (callIdx === 1) {
        throw new ProviderError('RETRYABLE_TRANSIENT', 'mock-img', 'Transient 503');
      }
      idx += 1;
      const out = join(dir, `scene-0${idx}.jpg`);
      copyFileSync(REAL_SCENE_01, out);
      expect(input.referenceImagePath).toBe(OFFICIAL_CONCEPT_A_PROFILE.referenceImagePath);
      return { assetPath: out, width: 1280, height: 720, modelVersion: 'mock-v1' };
    });

    const imgSvc = new ImageGenerationService(ctx.db, ctx.sqlite, mockImg);
    const first = await imgSvc.generateSceneImages(jobId, scriptVersionId, storyboard, {
      retryPolicy: { maxRetries: 2, timeoutMs: 5000, backoffMs: 1 },
      expectedAspectRatio: 16 / 9
    });
    expect(first).toHaveLength(5);
    expect(first.every((r) => !r.deduplicated && r.visualReviewStatus === 'PENDING_HUMAN_REVIEW')).toBe(true);

    const second = await imgSvc.generateSceneImages(jobId, scriptVersionId, storyboard);
    expect(second.every((r) => r.deduplicated)).toBe(true);
    expect(mockImg.calls).toBe(6); // 1 failed + 5 succeeded, 0 on second run
  });
});
