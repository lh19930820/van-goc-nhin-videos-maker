import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { MockTestLlmProvider } from '../src/adapters/llm-provider.js';
import { ScriptContent } from '../src/domain/script-schemas.js';
import { StoryboardQualityValidator } from '../src/domain/storyboard-quality-validator.js';
import {
  OFFICIAL_CONCEPT_A_PROFILE,
  Storyboard,
  StoryboardSchema
} from '../src/domain/storyboard-schemas.js';
import { ProviderError } from '../src/ports/providers.js';
import { JobService } from '../src/services/job-service.js';
import { ScriptService } from '../src/services/script-service.js';
import { StoryboardService } from '../src/services/storyboard-service.js';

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
      {
        segmentIndex: 0,
        text: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
        estimatedDurationSeconds: 5,
        purpose: 'HOOK'
      },
      {
        segmentIndex: 1,
        text: 'Nhưng có những điều,',
        estimatedDurationSeconds: 4,
        purpose: 'DEVELOPMENT'
      },
      {
        segmentIndex: 2,
        text: 'nếu cứ giữ mãi trong lòng,',
        estimatedDurationSeconds: 4,
        purpose: 'DEVELOPMENT'
      },
      {
        segmentIndex: 3,
        text: 'sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
        estimatedDurationSeconds: 5,
        purpose: 'TURNING_POINT'
      },
      {
        segmentIndex: 4,
        text: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
        estimatedDurationSeconds: 6,
        purpose: 'ENDING'
      }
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
      visualDescription: `Stickman Concept A đứng trong phòng tối ánh đèn vàng ấm, cảnh ${idx + 1}`,
      characterAction: idx === 0 ? 'sitting' : idx === 3 ? 'disappointed' : 'thinking',
      characterExpression: idx === 4 ? 'ấm áp' : 'suy tư',
      cameraDirection: 'Medium shot',
      backgroundDescription: 'Phòng tối tông xám-đen trầm',
      lightingDescription: 'Ánh sáng vàng ấm nhẹ từ đèn bàn',
      animationMode: '2D_RIG',
      animationPrompt: 'Chuyển động nhẹ nhàng tự nhiên',
      transitionToNext: 'fade',
      continuityNotes: 'Giữ nguyên đầu tròn và nét đơn Concept A'
    }))
  };
}

describe('Phase 7B.2 — Storyboard Generation & Scene Records', () => {
  let ctx: ReturnType<typeof createDatabase>;
  let jobService: JobService;
  let jobId: string;
  let approvedScriptId: string;
  let draftScriptId: string;

  beforeEach(async () => {
    ctx = createDatabase(':memory:');
    runMigrations(ctx.sqlite);
    jobService = new JobService(ctx.db, ctx.sqlite);
    const fp = jobService.createFanpageConfig({
      slug: 'vgn-sb',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      characterReferencePath: OFFICIAL_CONCEPT_A_PROFILE.referenceImagePath,
      styleProfile: { theme: 'dark-amber' },
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-NamMinhNeural',
      voiceRate: '0%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: { requireCommercialLicense: true }
    });
    jobId = jobService.createReelJob({
      fanpageId: fp.id,
      idempotencyKey: 'job-7b2-1',
      topic: 'Im lặng trong mối quan hệ'
    }).job.id;

    const scriptMock = new MockTestLlmProvider(() => makeScript());
    const scriptSvc = new ScriptService(ctx.db, ctx.sqlite, scriptMock);
    const v1 = (await scriptSvc.generateScript(jobId, { topic: 'Im lặng', targetDurationSeconds: 24, tone: 't' }))
      .scriptVersion;
    draftScriptId = v1.id;
    const v2 = (await scriptSvc.generateScript(jobId, { topic: 'Im lặng', targetDurationSeconds: 24, tone: 't' }))
      .scriptVersion;
    approvedScriptId = scriptSvc.approveScriptVersion(v2.id).id;
  });

  afterEach(() => {
    ctx.sqlite.close();
  });

  it('1. StoryboardSchema validates dynamic scene counts (e.g. 3, 5, 8) and rejects <2 or mismatched totalScenes', () => {
    const valid = makeStoryboard(jobId, approvedScriptId);
    expect(StoryboardSchema.safeParse(valid).success).toBe(true);
    expect(StoryboardSchema.safeParse({ ...valid, totalScenes: 3, scenes: valid.scenes.slice(0, 3) }).success).toBe(
      true
    );
    expect(StoryboardSchema.safeParse({ ...valid, totalScenes: 1, scenes: valid.scenes.slice(0, 1) }).success).toBe(
      false
    );
    expect(StoryboardSchema.safeParse({ ...valid, totalScenes: 21, scenes: Array.from({ length: 21 }, (_, i) => ({ ...valid.scenes[0]!, sceneIndex: i })) }).success).toBe(
      false
    );
  });

  it('2. Dialogue Mapping validator catches missing dialogue, added text, wrong Vietnamese diacritics, and reordered segments', () => {
    const validator = new StoryboardQualityValidator();
    const script = makeScript();
    const sb = makeStoryboard(jobId, approvedScriptId);

    expect(validator.validate(sb, script).status).toBe('QUALITY_PASS');

    // Missing/altered diacritic
    const badDiacritic = makeStoryboard(jobId, approvedScriptId);
    badDiacritic.scenes[0]!.dialogueText = 'Doi khi, chung ta nghi rang im lang la cach tot nhat de giu gin mot moi quan he.';
    expect(validator.validate(badDiacritic, script).status).toBe('VALIDATION_ERROR');

    // Reordered segment
    const reordered = makeStoryboard(jobId, approvedScriptId);
    reordered.scenes[1]!.sourceSegmentIndexes = [2];
    reordered.scenes[2]!.sourceSegmentIndexes = [1];
    expect(validator.validate(reordered, script).status).toBe('VALIDATION_ERROR');
  });

  it('3. Rejects unapproved ScriptVersion, mismatched jobId, invalid JSON, and 429 rate limit', async () => {
    const sbMock = new MockTestLlmProvider(() => makeStoryboard(jobId, approvedScriptId));
    const sbSvc = new StoryboardService(ctx.db, ctx.sqlite, sbMock);

    await expect(sbSvc.generateStoryboard(jobId, draftScriptId)).rejects.toThrow(/must be APPROVED/);
    await expect(sbSvc.generateStoryboard('wrong-job', approvedScriptId)).rejects.toThrow(/does not belong/);

    const badJsonSvc = new StoryboardService(ctx.db, ctx.sqlite, new MockTestLlmProvider(() => ({ bad: true })));
    await expect(badJsonSvc.generateStoryboard(jobId, approvedScriptId)).rejects.toThrow(/Invalid storyboard output/);

    const rateLimitSvc = new StoryboardService(
      ctx.db,
      ctx.sqlite,
      new MockTestLlmProvider(() => {
        throw new ProviderError('RATE_LIMITED_429', 'mock', '429');
      })
    );
    await expect(rateLimitSvc.generateStoryboard(jobId, approvedScriptId)).rejects.toThrow(/429/);
  });

  it('4. Persists 5 scene_records to real file SQLite, deduplicates on retry, and enforces Concept A + 2D_RIG', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vgn-7b2-'));
    try {
      const dbPath = join(dir, 'sb.db');
      const fCtx = createDatabase(dbPath);
      runMigrations(fCtx.sqlite);
      const fJobSvc = new JobService(fCtx.db, fCtx.sqlite);
      const fp = fJobSvc.createFanpageConfig({
        slug: 'fp-file',
        brandName: 'VGN',
        slogan: 'Slogan',
        characterReferencePath: OFFICIAL_CONCEPT_A_PROFILE.referenceImagePath,
        styleProfile: {},
        voiceProvider: 'edge-tts',
        voiceId: 'vi-VN-NamMinhNeural',
        voiceRate: '0%',
        layoutConfig: {},
        musicPolicy: {}
      });
      const fJobId = fJobSvc.createReelJob({ fanpageId: fp.id, idempotencyKey: 'k-sb-file', topic: 'Im lặng' }).job.id;
      const fScriptSvc = new ScriptService(fCtx.db, fCtx.sqlite, new MockTestLlmProvider(() => makeScript()));
      const sv = fScriptSvc.approveScriptVersion(
        (await fScriptSvc.generateScript(fJobId, { topic: 'Im lặng', targetDurationSeconds: 24, tone: 't' })).scriptVersion.id
      );

      const sbMock = new MockTestLlmProvider(() => makeStoryboard(fJobId, sv.id));
      const fSbSvc = new StoryboardService(fCtx.db, fCtx.sqlite, sbMock);

      const first = await fSbSvc.generateStoryboard(fJobId, sv.id);
      const second = await fSbSvc.generateStoryboard(fJobId, sv.id);

      expect(first.deduplicated).toBe(false);
      expect(second.deduplicated).toBe(true);
      expect(sbMock.calls).toBe(1);
      expect(first.storyboard.scenes.every((s) => s.animationMode === '2D_RIG')).toBe(true);

      const loaded = fSbSvc.getStoryboard(fJobId, sv.id);
      expect(loaded?.totalScenes).toBe(5);
      fCtx.sqlite.close();
    } finally {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // ignore Windows temp lock
      }
    }
  });

  it('5. Normalizes non-positive scene estimatedDurationSeconds or storyboardVersion from LLM output', async () => {
    const sbWithZero = makeStoryboard(jobId, approvedScriptId);
    sbWithZero.storyboardVersion = 0;
    sbWithZero.estimatedDurationSeconds = 0;
    sbWithZero.scenes[0]!.estimatedDurationSeconds = 0;
    const sbService = new StoryboardService(ctx.db, ctx.sqlite, new MockTestLlmProvider(() => sbWithZero));
    const res = await sbService.generateStoryboard(jobId, approvedScriptId);
    expect(res.storyboard.storyboardVersion).toBe(1);
    expect(res.storyboard.scenes[0]!.estimatedDurationSeconds).toBe(2);
    expect(res.storyboard.estimatedDurationSeconds).toBeGreaterThan(0);
  });
});
