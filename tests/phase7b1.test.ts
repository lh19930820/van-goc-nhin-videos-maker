import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { MockTestLlmProvider } from '../src/adapters/llm-provider.js';
import { ScriptQualityValidator } from '../src/domain/script-quality-validator.js';
import { countVietnameseWords, ScriptContent, TopicInputSchema } from '../src/domain/script-schemas.js';
import { ProviderError } from '../src/ports/providers.js';
import { buildVgnScriptPrompt } from '../src/prompts/vgn-script-prompt.js';
import { JobService } from '../src/services/job-service.js';
import { ScriptService } from '../src/services/script-service.js';

function makeValidScript(overrides: Partial<ScriptContent> = {}): ScriptContent {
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
        estimatedDurationSeconds: 6,
        purpose: 'HOOK'
      },
      {
        segmentIndex: 1,
        text: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng,',
        estimatedDurationSeconds: 6,
        purpose: 'DEVELOPMENT'
      },
      {
        segmentIndex: 2,
        text: 'sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
        estimatedDurationSeconds: 6,
        purpose: 'TURNING_POINT'
      },
      {
        segmentIndex: 3,
        text: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
        estimatedDurationSeconds: 6,
        purpose: 'ENDING'
      }
    ],
    ...overrides
  };
}

describe('Phase 7B.1 — Script Generation & Versioning', () => {
  let ctx: ReturnType<typeof createDatabase>;
  let jobService: JobService;
  let jobId: string;

  beforeEach(() => {
    ctx = createDatabase(':memory:');
    runMigrations(ctx.sqlite);
    jobService = new JobService(ctx.db, ctx.sqlite);
    const fp = jobService.createFanpageConfig({
      slug: 'van-goc-nhin',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      characterReferencePath: 'assets/characters/official/reference/official-character-reference.jpg',
      styleProfile: { theme: 'dark-amber' },
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-NamMinhNeural',
      voiceRate: '0%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: { requireCommercialLicense: true }
    });
    jobId = jobService.createReelJob({
      fanpageId: fp.id,
      idempotencyKey: 'job-7b1-1',
      topic: 'Im lặng trong mối quan hệ'
    }).job.id;
  });

  afterEach(() => {
    ctx.sqlite.close();
  });

  it('1. Validates topic input, word count, and prompt template', () => {
    expect(() => TopicInputSchema.parse({ topic: 'ab' })).toThrow();
    const valid = TopicInputSchema.parse({ topic: 'Kiếm tiền tuy khó, tiết kiệm tiền còn khó hơn' });
    expect(valid.targetDurationSeconds).toBeUndefined();
    expect(countVietnameseWords('Một thế giới, muôn cách nhìn.')).toBe(6);

    const prompt = buildVgnScriptPrompt(valid);
    expect(prompt).toContain('Vạn Góc Nhìn');
    expect(prompt).toContain('Một thế giới, muôn cách nhìn.');
  });

  it('2. ScriptQualityValidator distinguishes PASS, WARNING, and VALIDATION_ERROR', () => {
    const validator = new ScriptQualityValidator();
    expect(validator.validate(makeValidScript()).status).toBe('QUALITY_PASS');

    const withFacts = makeValidScript({ factualClaims: ['80% cặp đôi...'] });
    expect(validator.validate(withFacts).status).toBe('QUALITY_WARNING');

    const noHook = makeValidScript({
      segments: [
        { segmentIndex: 0, text: 'A', estimatedDurationSeconds: 12, purpose: 'DEVELOPMENT' },
        { segmentIndex: 1, text: 'B', estimatedDurationSeconds: 12, purpose: 'ENDING' }
      ]
    });
    expect(validator.validate(noHook).status).toBe('VALIDATION_ERROR');
  });

  it('3. Generates script via MockTestLlmProvider, retries transient error, and persists to SQLite', async () => {
    const mock = new MockTestLlmProvider((callIndex) => {
      if (callIndex === 1) {
        throw new ProviderError('RETRYABLE_TRANSIENT', 'mock', 'Temporary timeout');
      }
      return makeValidScript();
    });
    const scriptService = new ScriptService(ctx.db, ctx.sqlite, mock);

    const res = await scriptService.generateScript(
      jobId,
      { topic: 'Im lặng trong mối quan hệ', targetDurationSeconds: 24, tone: 'thoughtful-empathetic' },
      { retryPolicy: { maxRetries: 2, timeoutMs: 5000, backoffMs: 1 } }
    );

    expect(mock.calls).toBe(2);
    expect(res.scriptVersion.version).toBe(1);
    expect(res.scriptVersion.status).toBe('DRAFT');
    expect(res.scriptVersion.isApproved).toBe(false);
    expect(res.quality.status).toBe('QUALITY_PASS');
  });

  it('4. Invalid JSON/schema or non-retryable provider failure does NOT create a script version', async () => {
    const badProvider = new MockTestLlmProvider(() => ({ invalid: true }));
    const scriptService = new ScriptService(ctx.db, ctx.sqlite, badProvider);

    await expect(
      scriptService.generateScript(jobId, {
        topic: 'Chủ đề test',
        targetDurationSeconds: 24,
        tone: 'thoughtful-empathetic'
      })
    ).rejects.toThrow(/Invalid script output/);

    expect(scriptService.getScriptVersions(jobId)).toHaveLength(0);
  });

  it('5. Revision creates new version, preserves history, and APPROVED version is immutable', async () => {
    const mock = new MockTestLlmProvider(() => makeValidScript());
    const scriptService = new ScriptService(ctx.db, ctx.sqlite, mock);

    const v1 = (
      await scriptService.generateScript(jobId, {
        topic: 'Im lặng',
        targetDurationSeconds: 24,
        tone: 'thoughtful-empathetic'
      })
    ).scriptVersion;

    const approvedV1 = scriptService.approveScriptVersion(v1.id);
    expect(approvedV1.status).toBe('APPROVED');
    expect(approvedV1.isApproved).toBe(true);

    expect(() => scriptService.approveScriptVersion(v1.id)).toThrow(/already APPROVED/);
    expect(() => scriptService.rejectScriptVersion(v1.id)).toThrow(/Cannot reject APPROVED/);

    const revised = makeValidScript({ title: 'Tiêu đề chỉnh sửa v2' });
    const v2 = scriptService.createRevisedVersion(v1.id, revised);
    expect(v2.version).toBe(2);
    expect(v2.status).toBe('DRAFT');

    const versions = scriptService.getScriptVersions(jobId);
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    expect(scriptService.getScriptVersionDetail(v1.id)?.content?.title).toBe(
      'Im Lặng Không Phải Lúc Nào Cũng Tốt'
    );
  });

  it('6. Editorial review pass rewrites weak draft up to 2 times until >= 8/10 when enableEditorialReview is true', async () => {
    const mock = new MockTestLlmProvider((callIdx) => {
      if (callIdx === 1) {
        return makeValidScript({ title: 'TIÊU ĐỀ NHÁP YẾU' });
      }
      if (callIdx === 2) {
        return {
          minScore: 4,
          averageScore: 5.5,
          primaryIssue: 'Liệt kê sáo rỗng',
          weaknesses: ['Liệt kê sáo rỗng'],
          needsRewrite: true,
          revisedScript: makeValidScript({ title: 'TIÊU ĐỀ ĐÃ ĐƯỢC BIÊN TẬP LẠI' }),
        };
      }
      return {
        minScore: 8,
        averageScore: 8.6,
        needsRewrite: false,
        revisedScript: null,
      };
    });
    const scriptService = new ScriptService(ctx.db, ctx.sqlite, mock);
    const res = await scriptService.generateScript(
      jobId,
      { topic: 'Im lặng', targetDurationSeconds: 24, tone: 'thoughtful-empathetic' },
      { enableEditorialReview: true }
    );
    expect(mock.calls).toBe(3);
    expect(res.content.title).toBe('TIÊU ĐỀ ĐÃ ĐƯỢC BIÊN TẬP LẠI');
    expect(res.scriptVersion.title).toBe('TIÊU ĐỀ ĐÃ ĐƯỢC BIÊN TẬP LẠI');
  });

  it('7. Phase E3 passes ScriptQualityValidator lintIssues into Editorial Critic without extra LLM calls', async () => {
    const capturedPrompts: string[] = [];
    const mock = new MockTestLlmProvider((callIdx, prompt) => {
      capturedPrompts.push(prompt);
      if (callIdx === 1) {
        return makeValidScript({
          title: 'BỐ MẸ CẰN NHÈ MỖI NGÀY KHI CON VỀ MUỘN',
          segments: [
            { segmentIndex: 0, text: 'Bạn từng bực bội khi bố mẹ cằn nhè.', estimatedDurationSeconds: 6, purpose: 'HOOK' },
            { segmentIndex: 1, text: 'Rồi góc bàn của Nam lại im ắng.', estimatedDurationSeconds: 6, purpose: 'DEVELOPMENT' },
            { segmentIndex: 2, text: 'Thấu hiểu là khi ta chọn lắng nghe.', estimatedDurationSeconds: 6, purpose: 'ENDING' },
          ],
          totalWordCount: 25,
          estimatedDurationSeconds: 18,
        });
      }
      if (callIdx === 2) {
        return {
          minScore: 6,
          averageScore: 7.0,
          primaryIssue: 'Sai chính tả cằn nhè và nhảy ngôi kể',
          needsRewrite: true,
          revisedScript: makeValidScript({ title: 'KHI NGƯỜI LỚN CŨNG MỆT MỎI' }),
        };
      }
      return {
        minScore: 9,
        averageScore: 9.0,
        needsRewrite: false,
        revisedScript: null,
      };
    });

    const scriptService = new ScriptService(ctx.db, ctx.sqlite, mock);
    const res = await scriptService.generateScript(
      jobId,
      { topic: 'Cha mẹ và con cái', targetDurationSeconds: 24, tone: 'thoughtful-empathetic' },
      { enableEditorialReview: true }
    );

    expect(mock.calls).toBe(3);
    expect(capturedPrompts[1]).toContain('Cảnh báo từ Automated Lint');
    expect(capturedPrompts[1]).toContain('SUSPECT_VIETNAMESE_TYPO_WARNING');
    expect(capturedPrompts[1]).toContain('POV_WHIPLASH_WARNING');
    expect(capturedPrompts[1]).toContain('HOOK_TITLE_TOO_LONG_WARNING');
    expect(capturedPrompts[1]).toContain('KHÔNG mù quáng làm theo heuristic');
    expect(res.content.title).toBe('KHI NGƯỜI LỚN CŨNG MỆT MỎI');
  });
});
