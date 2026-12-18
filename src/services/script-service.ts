import { createHash, randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import type { AppDatabase, SqliteClient } from '../db/client.js';
import { fanpageConfigs, jobEventLogs, reelJobs, scriptVersions } from '../db/schema.js';
import { sanitizeChannelOutroCta } from './video-ingest-service.js';
import { ScriptQualityReport, ScriptQualityValidator } from '../domain/script-quality-validator.js';
import {
  countVietnameseWords,
  ScriptContent,
  ScriptContentSchema,
  TopicInput,
  TopicInputSchema
} from '../domain/script-schemas.js';
import { LlmProvider, ProviderError, RetryPolicy } from '../ports/providers.js';
import {
  buildVgnEditorialReviewPrompt,
  buildVgnScriptPrompt,
  VGN_SCRIPT_PROMPT_VERSION,
} from '../prompts/vgn-script-prompt.js';

function normalizeScriptRaw(rawResult: unknown): unknown {
  if (
    rawResult &&
    typeof rawResult === 'object' &&
    !Array.isArray(rawResult) &&
    Array.isArray((rawResult as Record<string, unknown>)['segments'])
  ) {
    const rawSegs = (rawResult as { segments: Array<Record<string, unknown>> }).segments;
    const segs = rawSegs.map((s) => ({ ...s }));

    // Deduplicate HOOK (keep index 0 or first HOOK) and ENDING (keep last ENDING)
    const hookIndices = segs.map((s, i) => (s['purpose'] === 'HOOK' ? i : -1)).filter((i) => i >= 0);
    if (hookIndices.length > 1) {
      const keepHook = hookIndices.includes(0) ? 0 : hookIndices[0]!;
      for (const idx of hookIndices) {
        if (idx !== keepHook) segs[idx]!['purpose'] = 'DEVELOPMENT';
      }
    }

    const endingIndices = segs.map((s, i) => (s['purpose'] === 'ENDING' ? i : -1)).filter((i) => i >= 0);
    if (endingIndices.length > 1) {
      const keepEnding = endingIndices[endingIndices.length - 1]!;
      for (const idx of endingIndices) {
        if (idx !== keepEnding) segs[idx]!['purpose'] = 'DEVELOPMENT';
      }
    }

    const computedWords = segs
      .map((s) => (typeof s?.['text'] === 'string' ? countVietnameseWords(s['text']) : 0))
      .reduce((a, b) => a + b, 0);
    return {
      ...(rawResult as Record<string, unknown>),
      segments: segs,
      ...(computedWords > 0 ? { totalWordCount: computedWords } : {}),
    };
  }
  return rawResult;
}

export class ScriptService {
  private readonly validator = new ScriptQualityValidator();

  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
    private readonly llmProvider: LlmProvider
  ) {}

  async generateScript(
    jobId: string,
    rawInput: TopicInput,
    options: { retryPolicy?: RetryPolicy; modelVersion?: string; enableEditorialReview?: boolean } = {}
  ): Promise<{
    scriptVersion: typeof scriptVersions.$inferSelect;
    content: ScriptContent;
    quality: ScriptQualityReport;
  }> {
    const input = TopicInputSchema.parse(rawInput);
    const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get();
    if (!job) {
      throw new Error(`ReelJob not found: ${jobId}`);
    }

    const prompt = buildVgnScriptPrompt(input);
    const policy: RetryPolicy = options.retryPolicy ?? { maxRetries: 2, timeoutMs: 15000, backoffMs: 100 };

    let rawResult: unknown;
    let lastErr: unknown;
    for (let attempt = 0; attempt <= policy.maxRetries; attempt++) {
      try {
        rawResult = await this.llmProvider.generateStructured({
          prompt,
          schemaName: 'ScriptContentSchema',
          policy
        });
        lastErr = undefined;
        break;
      } catch (err) {
        lastErr = err;
        const isRetryable = err instanceof ProviderError && err.category === 'RETRYABLE_TRANSIENT';
        if (!isRetryable || attempt === policy.maxRetries) {
          throw err;
        }
        if (policy.backoffMs > 0) {
          await new Promise((r) => setTimeout(r, policy.backoffMs * (attempt + 1)));
        }
      }
    }
    if (lastErr) throw lastErr;

    const parsed = ScriptContentSchema.safeParse(normalizeScriptRaw(rawResult));
    if (!parsed.success) {
      throw new ProviderError(
        'VALIDATION_ERROR',
        this.llmProvider.name,
        `Invalid script output: ${parsed.error.issues.map((i) => i.message).join('; ')}`
      );
    }

    let content = parsed.data;
    const shouldEditorialReview = options.enableEditorialReview ?? this.llmProvider.name !== 'mock-test-llm';
    const maxEditorialRewrites = 2;
    if (shouldEditorialReview) {
      for (let iter = 1; iter <= maxEditorialRewrites; iter++) {
        try {
          const preReviewQuality = this.validator.validate(content, input.targetDurationSeconds);
          const lintIssues = [...preReviewQuality.issues.filter((i) => i.severity === 'QUALITY_WARNING')];
          const actualWords = countVietnameseWords(content.segments.map((s) => s.text).join(' '));
          if (actualWords < 115 && (input.targetDurationSeconds === undefined || input.targetDurationSeconds >= 28)) {
            lintIssues.push({
              code: 'WORD_COUNT_BELOW_TARGET',
              severity: 'QUALITY_WARNING',
              message: `Tổng số từ hiện tại (${actualWords} từ, ~${Math.round(actualWords / 4.2)}s thực tế) còn hơi ngắn so với mục tiêu 28–40s (120–170 từ). Nếu câu chuyện còn chỗ phát triển tự nhiên, hãy bổ sung 1 nhịp tình huống hoặc chi tiết đời thực cụ thể (không nhồi chữ sáo rỗng).`,
            });
          }
          const review = await this.llmProvider.generateStructured<{
            minScore?: number;
            averageScore?: number;
            primaryIssue?: string;
            weaknesses?: string[];
            needsRewrite?: boolean;
            revisedScript?: unknown;
          }>({
            prompt: buildVgnEditorialReviewPrompt(input, content, iter, lintIssues),
            schemaName: 'EditorialReviewResultSchema',
            policy,
          });
          const scoreBelowThreshold =
            (typeof review?.minScore === 'number' && review.minScore < 8) ||
            (typeof review?.averageScore === 'number' && review.averageScore < 8);
          if (!(review?.needsRewrite || scoreBelowThreshold) || !review?.revisedScript) {
            break;
          }
          const revParsed = ScriptContentSchema.safeParse(normalizeScriptRaw(review.revisedScript));
          if (!revParsed.success) {
            break;
          }
          const revQuality = this.validator.validate(revParsed.data, input.targetDurationSeconds);
          if (revQuality.status === 'VALIDATION_ERROR') {
            break;
          }
          content = revParsed.data;
        } catch {
          // Keep last validated draft if editorial review pass fails transiently
          break;
        }
      }
    }

    const fpRow = this.db
      .select({ brandName: fanpageConfigs.brandName })
      .from(fanpageConfigs)
      .where(eq(fanpageConfigs.id, job.fanpageId))
      .get();
    const brandName = fpRow?.brandName ?? 'Vạn Góc Nhìn';
    content = {
      ...content,
      ending: sanitizeChannelOutroCta(content.ending, brandName),
      segments: content.segments.map((s) => ({
        ...s,
        text: sanitizeChannelOutroCta(s.text, brandName),
      })),
    };

    const quality = this.validator.validate(content, input.targetDurationSeconds);
    if (quality.status === 'VALIDATION_ERROR') {
      throw new ProviderError(
        'VALIDATION_ERROR',
        this.llmProvider.name,
        `Script failed quality validation: ${quality.issues.map((i) => i.message).join('; ')}`
      );
    }

    const narrationVi = content.segments.map((s) => s.text).join(' ');
    const inputHash = createHash('sha256')
      .update(JSON.stringify({ prompt, content }), 'utf8')
      .digest('hex');

    const scriptVersion = this.insertNewVersion(jobId, {
      title: content.title,
      narrationVi,
      subtitleText: narrationVi,
      estimatedDurationS: content.estimatedDurationSeconds,
      contentJson: JSON.stringify(content),
      promptVersion: VGN_SCRIPT_PROMPT_VERSION,
      providerName: this.llmProvider.name,
      modelVersion: options.modelVersion ?? 'default',
      inputHash
    });

    return { scriptVersion, content, quality };
  }

  saveDraftScriptContent(
    jobId: string,
    rawContent: ScriptContent,
    options: { promptVersion?: string; providerName?: string; modelVersion?: string } = {},
  ): {
    scriptVersion: typeof scriptVersions.$inferSelect;
    content: ScriptContent;
    quality: ScriptQualityReport;
  } {
    const content = ScriptContentSchema.parse(rawContent);
    const quality = this.validator.validate(content);
    if (quality.status === 'VALIDATION_ERROR') {
      throw new ProviderError(
        'VALIDATION_ERROR',
        options.providerName ?? 'video-ingest',
        `Script failed quality validation: ${quality.issues.map((i) => i.message).join('; ')}`,
      );
    }
    const narrationVi = content.segments.map((s) => s.text).join(' ');
    const inputHash = createHash('sha256').update(JSON.stringify(content), 'utf8').digest('hex');
    const scriptVersion = this.insertNewVersion(jobId, {
      title: content.title,
      narrationVi,
      subtitleText: narrationVi,
      estimatedDurationS: content.estimatedDurationSeconds,
      contentJson: JSON.stringify(content),
      promptVersion: options.promptVersion ?? 'video-transcript-v1',
      providerName: options.providerName ?? 'whisper-verbatim',
      modelVersion: options.modelVersion ?? 'default',
      inputHash,
    });
    return { scriptVersion, content, quality };
  }

  getScriptVersions(jobId: string) {
    return this.db
      .select()
      .from(scriptVersions)
      .where(eq(scriptVersions.jobId, jobId))
      .orderBy(asc(scriptVersions.version))
      .all();
  }

  getScriptVersionDetail(scriptVersionId: string) {
    const row = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, scriptVersionId)).get();
    if (!row) return null;
    return {
      ...row,
      content: row.contentJson ? (JSON.parse(row.contentJson) as ScriptContent) : null
    };
  }

  createRevisedVersion(scriptVersionId: string, revisedContent: ScriptContent) {
    const base = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, scriptVersionId)).get();
    if (!base) {
      throw new Error(`ScriptVersion not found: ${scriptVersionId}`);
    }

    const content = ScriptContentSchema.parse(revisedContent);
    const narrationVi = content.segments.map((s) => s.text).join(' ');
    const inputHash = createHash('sha256').update(JSON.stringify(content), 'utf8').digest('hex');

    return this.insertNewVersion(base.jobId, {
      title: content.title,
      narrationVi,
      subtitleText: narrationVi,
      estimatedDurationS: content.estimatedDurationSeconds,
      contentJson: JSON.stringify(content),
      promptVersion: base.promptVersion ?? VGN_SCRIPT_PROMPT_VERSION,
      providerName: 'manual-revision',
      modelVersion: 'human-edited',
      inputHash
    });
  }

  approveScriptVersion(scriptVersionId: string) {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, scriptVersionId)).get();
      if (!row) throw new Error(`ScriptVersion not found: ${scriptVersionId}`);
      if (row.status === 'APPROVED') {
        throw new Error(`ScriptVersion ${scriptVersionId} is already APPROVED and immutable`);
      }
      if (row.status === 'REJECTED') {
        throw new Error(`Cannot approve REJECTED ScriptVersion ${scriptVersionId}; create a revised version instead`);
      }

      this.db
        .update(scriptVersions)
        .set({ status: 'APPROVED', isApproved: true })
        .where(eq(scriptVersions.id, scriptVersionId))
        .run();

      this.db
        .insert(jobEventLogs)
        .values({
          id: randomUUID(),
          jobId: row.jobId,
          sceneIndex: null,
          stage: 'SCRIPT_APPROVAL',
          level: 'INFO',
          message: `Approved script_version v${row.version} (${scriptVersionId})`,
          createdAt: new Date().toISOString()
        })
        .run();

      const updated = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, scriptVersionId)).get()!;
      this.sqlite.exec('COMMIT');
      return updated;
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  rejectScriptVersion(scriptVersionId: string, reason?: string) {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, scriptVersionId)).get();
      if (!row) throw new Error(`ScriptVersion not found: ${scriptVersionId}`);
      if (row.status === 'APPROVED') {
        throw new Error(`Cannot reject APPROVED ScriptVersion ${scriptVersionId}; create a revised version instead`);
      }

      this.db
        .update(scriptVersions)
        .set({ status: 'REJECTED', isApproved: false })
        .where(eq(scriptVersions.id, scriptVersionId))
        .run();

      this.db
        .insert(jobEventLogs)
        .values({
          id: randomUUID(),
          jobId: row.jobId,
          sceneIndex: null,
          stage: 'SCRIPT_APPROVAL',
          level: 'WARN',
          message: `Rejected script_version v${row.version}${reason ? `: ${reason}` : ''}`,
          createdAt: new Date().toISOString()
        })
        .run();

      const updated = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, scriptVersionId)).get()!;
      this.sqlite.exec('COMMIT');
      return updated;
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  private insertNewVersion(
    jobId: string,
    data: {
      title: string;
      narrationVi: string;
      subtitleText: string;
      estimatedDurationS: number;
      contentJson: string;
      promptVersion: string;
      providerName: string;
      modelVersion: string;
      inputHash: string;
    }
  ) {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const maxRow = this.db
        .select({ maxVer: sql<number>`COALESCE(MAX(${scriptVersions.version}), 0)` })
        .from(scriptVersions)
        .where(eq(scriptVersions.jobId, jobId))
        .get();

      const nextVersion = (maxRow?.maxVer ?? 0) + 1;
      const id = randomUUID();
      const now = new Date().toISOString();

      this.db
        .insert(scriptVersions)
        .values({
          id,
          jobId,
          version: nextVersion,
          title: data.title,
          narrationVi: data.narrationVi,
          subtitleText: data.subtitleText,
          estimatedDurationS: data.estimatedDurationS,
          isApproved: false,
          status: 'DRAFT',
          contentJson: data.contentJson,
          promptVersion: data.promptVersion,
          providerName: data.providerName,
          modelVersion: data.modelVersion,
          inputHash: data.inputHash,
          createdAt: now
        })
        .run();

      this.db
        .insert(jobEventLogs)
        .values({
          id: randomUUID(),
          jobId,
          sceneIndex: null,
          stage: 'SCRIPT_GENERATION',
          level: 'INFO',
          message: `Created script_version v${nextVersion} (${id})`,
          createdAt: now
        })
        .run();

      const created = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, id)).get()!;
      this.sqlite.exec('COMMIT');
      return created;
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  }
}
