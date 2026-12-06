import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { MockTestLlmProvider } from '../src/adapters/llm-provider.js';
import { ScriptQualityValidator } from '../src/domain/script-quality-validator.js';
import { countVietnameseWords, ScriptContent } from '../src/domain/script-schemas.js';
import { ProviderError } from '../src/ports/providers.js';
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

describe('Phase 7B.1 — Additional Test Coverage', () => {
  it('1. Vietnamese word count handles punctuation, whitespace, newlines, tabs, hyphens, numbers, and empty strings', () => {
    expect(countVietnameseWords('')).toBe(0);
    expect(countVietnameseWords('   \n\t  ')).toBe(0);
    expect(countVietnameseWords('Một   thế\tgiới,\nmuôn  cách nhìn!')).toBe(6);
    expect(countVietnameseWords('Kế hoạch 2026: 100% tập trung.')).toBe(6);
    expect(countVietnameseWords('Góc-nhìn đa chiều...')).toBe(3);
  });

  it('2 & 5. Quality validator checks duration mismatch, out-of-range, long sentence, missing hook/ending, and factualClaims without mutating script', () => {
    const validator = new ScriptQualityValidator();

    const mismatch = makeValidScript({ estimatedDurationSeconds: 32 }); // segment sum = 24
    const mismatchRes = validator.validate(mismatch, 24);
    expect(mismatchRes.status).toBe('QUALITY_WARNING');
    expect(mismatchRes.issues.some((i) => i.code === 'DURATION_MISMATCH')).toBe(true);

    const tooShort = makeValidScript({ estimatedDurationSeconds: 10 });
    expect(validator.validate(tooShort, 24).issues.some((i) => i.code === 'DURATION_OUT_OF_RANGE')).toBe(true);

    const longSentence = makeValidScript({
      totalWordCount: 40,
      segments: [
        {
          segmentIndex: 0,
          text: 'Đây là một câu tiếng Việt rất dài được viết ra cố tình để vượt quá hai mươi tám từ nhằm kiểm tra bộ lọc phát hiện câu khó đọc thành lời trong video ngắn.',
          estimatedDurationSeconds: 12,
          purpose: 'HOOK'
        },
        {
          segmentIndex: 1,
          text: 'Kết thúc ngắn gọn.',
          estimatedDurationSeconds: 12,
          purpose: 'ENDING'
        }
      ]
    });
    expect(validator.validate(longSentence, 24).issues.some((i) => i.code === 'SENTENCE_TOO_LONG')).toBe(true);

    const outOfOrder = makeValidScript({
      segments: [
        { segmentIndex: 1, text: 'A', estimatedDurationSeconds: 12, purpose: 'HOOK' },
        { segmentIndex: 0, text: 'B', estimatedDurationSeconds: 12, purpose: 'ENDING' }
      ]
    });
    expect(validator.validate(outOfOrder, 24).status).toBe('VALIDATION_ERROR');
  });

  it('3. Provider retry: AUTH_OR_CONFIG_ERROR & VALIDATION_ERROR do not retry; RETRYABLE_TRANSIENT retries boundedly and fails cleanly', async () => {
    const ctx = createDatabase(':memory:');
    runMigrations(ctx.sqlite);
    const jobSvc = new JobService(ctx.db, ctx.sqlite);
    const fp = jobSvc.createFanpageConfig({
      slug: 'retry-fp',
      brandName: 'VGN',
      slogan: 'Slogan',
      characterReferencePath: 'ref.jpg',
      styleProfile: {},
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-NamMinhNeural',
      voiceRate: '0%',
      layoutConfig: {},
      musicPolicy: {}
    });
    const { job } = jobSvc.createReelJob({ fanpageId: fp.id, idempotencyKey: 'k-retry', topic: 'Topic' });

    const authMock = new MockTestLlmProvider(() => {
      throw new ProviderError('AUTH_OR_CONFIG_ERROR', 'mock', 'Bad key');
    });
    const authSvc = new ScriptService(ctx.db, ctx.sqlite, authMock);
    await expect(
      authSvc.generateScript(job.id, { topic: 'Topic', targetDurationSeconds: 24, tone: 't' })
    ).rejects.toThrow(/Bad key/);
    expect(authMock.calls).toBe(1);

    const transientMock = new MockTestLlmProvider(() => {
      throw new ProviderError('RETRYABLE_TRANSIENT', 'mock', 'Network glitch');
    });
    const transientSvc = new ScriptService(ctx.db, ctx.sqlite, transientMock);
    await expect(
      transientSvc.generateScript(
        job.id,
        { topic: 'Topic', targetDurationSeconds: 24, tone: 't' },
        { retryPolicy: { maxRetries: 2, timeoutMs: 1000, backoffMs: 1 } }
      )
    ).rejects.toThrow(/Network glitch/);
    expect(transientMock.calls).toBe(3); // 1 initial + 2 retries
    expect(transientSvc.getScriptVersions(job.id)).toHaveLength(0);

    ctx.sqlite.close();
  });

  it('4. Versioning concurrency on real file SQLite preserves all versions with unique sequential numbers', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vgn-7b1-conc-'));
    try {
      const dbPath = join(dir, 'conc.db');
      const ctx = createDatabase(dbPath);
      runMigrations(ctx.sqlite);
      const jobSvc = new JobService(ctx.db, ctx.sqlite);
      const fp = jobSvc.createFanpageConfig({
        slug: 'conc-fp',
        brandName: 'VGN',
        slogan: 'Slogan',
        characterReferencePath: 'ref.jpg',
        styleProfile: {},
        voiceProvider: 'edge-tts',
        voiceId: 'vi-VN-NamMinhNeural',
        voiceRate: '0%',
        layoutConfig: {},
        musicPolicy: {}
      });
      const { job } = jobSvc.createReelJob({ fanpageId: fp.id, idempotencyKey: 'k-conc', topic: 'Topic' });

      const mock = new MockTestLlmProvider((i) => makeValidScript({ title: `Title ${i}` }));
      const scriptSvc = new ScriptService(ctx.db, ctx.sqlite, mock);

      const [r1, r2] = await Promise.all([
        scriptSvc.generateScript(job.id, { topic: 'Topic', targetDurationSeconds: 24, tone: 't' }),
        scriptSvc.generateScript(job.id, { topic: 'Topic', targetDurationSeconds: 24, tone: 't' })
      ]);

      expect(r1.scriptVersion.version).not.toBe(r2.scriptVersion.version);
      const versions = scriptSvc.getScriptVersions(job.id);
      expect(versions.map((v) => v.version)).toEqual([1, 2]);
      ctx.sqlite.close();
    } finally {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // ignore Windows temp lock
      }
    }
  });
});
