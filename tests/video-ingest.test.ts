import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockTestLlmProvider } from '../src/adapters/llm-provider.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { JobService } from '../src/services/job-service.js';
import { ScriptService } from '../src/services/script-service.js';
import {
  buildSegmentsFromTranscript,
  sanitizeChannelOutroCta,
  VideoIngestService,
} from '../src/services/video-ingest-service.js';
import { renderTopicInputPageHtml } from '../src/ui/topic-input-page.js';

describe('Video Upload Ingest (REWRITE_ORIGINAL & KEEP_TRANSCRIPT)', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vgn-ingest-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('1. buildSegmentsFromTranscript groups fragments and ensures at least 2 segments (HOOK + ENDING)', () => {
    const single = buildSegmentsFromTranscript([
      { text: 'Câu thứ nhất mở đầu vấn đề. Câu thứ hai kết luận ngắn gọn.', startMs: 0, endMs: 6000 },
    ]);
    expect(single).toHaveLength(2);
    expect(single[0]!.purpose).toBe('HOOK');
    expect(single[1]!.purpose).toBe('ENDING');

    const multi = buildSegmentsFromTranscript([
      { text: 'Mở đầu thu hút sự chú ý ngay.', startMs: 0, endMs: 5000 },
      { text: 'Diễn biến tiếp theo của câu chuyện đời thường.', startMs: 5000, endMs: 12000 },
      { text: 'Lời kết đọng lại nhiều suy ngẫm.', startMs: 12000, endMs: 18000 },
    ]);
    expect(multi.length).toBeGreaterThanOrEqual(2);
    expect(multi[0]!.purpose).toBe('HOOK');
    expect(multi[multi.length - 1]!.purpose).toBe('ENDING');
  });

  it('2. VideoIngestService + ScriptService save verbatim transcript as DRAFT ScriptVersion', async () => {
    const ctx = createDatabase(join(dir, 'test.db'));
    try {
      runMigrations(ctx.sqlite);
      const jobSvc = new JobService(ctx.db, ctx.sqlite);
      const fp = jobSvc.createFanpageConfig({
        slug: 'vgn',
        brandName: 'Vạn Góc Nhìn',
        slogan: 'Một thế giới, muôn cách nhìn.',
        characterReferencePath: 'dynamic',
        styleProfile: {},
        voiceProvider: 'edge-tts',
        voiceId: 'vi-VN-NamMinhNeural',
        voiceRate: '+0%',
        layoutConfig: { width: 1080, height: 1920 },
        musicPolicy: {},
      });
      const { job } = jobSvc.createReelJob({
        fanpageId: fp.id,
        topic: 'Video tải lên',
        idempotencyKey: 'ingest-keep-1',
      });

      const ingestSvc = new VideoIngestService();
      const segments = buildSegmentsFromTranscript([
        { text: 'Đừng vội phán xét người khác khi chưa đi hết đôi giày của họ.', startMs: 0, endMs: 6000 },
        { text: 'Mỗi người đều có một cuộc chiến thầm lặng phía sau nụ cười.', startMs: 6000, endMs: 14000 },
      ]);
      const mockLlm = new MockTestLlmProvider(() => ({}));
      const content = await ingestSvc.buildVerbatimScriptContent({
        topicHint: 'Thấu hiểu người khác',
        transcribed: {
          fullTranscript: segments.map((s) => s.text).join(' '),
          segments,
          durationSeconds: 14,
        },
        llmProvider: mockLlm,
      });

      const scriptSvc = new ScriptService(ctx.db, ctx.sqlite, mockLlm);
      const saved = scriptSvc.saveDraftScriptContent(job.id, content);
      expect(saved.scriptVersion.status).toBe('DRAFT');
      expect(saved.content.segments.map((s) => s.text)).toEqual(segments.map((s) => s.text));
    } finally {
      ctx.sqlite.close();
    }
  });

  it('3. TopicInputPage renders Upload Video control with both REWRITE_ORIGINAL and KEEP_TRANSCRIPT modes', () => {
    const html = renderTopicInputPageHtml({
      fanpageId: 'fp-1',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      jobs: [],
    });
    expect(html).toContain('sourceVideoFile');
    expect(html).toContain('REWRITE_ORIGINAL');
    expect(html).toContain('KEEP_TRANSCRIPT');
    expect(html).toContain('/api/drafts/from-video');
  });

  it('4. sanitizeChannelOutroCta replaces third-party subscribe/follow channel CTAs with active brandName', () => {
    const sample1 = 'Hãy subscribe cho kênh Ghiền Mì Gõ Để không bỏ lỡ những video hấp dẫn';
    const res1 = sanitizeChannelOutroCta(sample1, 'Vạn Góc Nhìn');
    expect(res1).not.toContain('Ghiền Mì Gõ');
    expect(res1.toLowerCase()).not.toContain('subscribe');
    expect(res1).toContain('Vạn Góc Nhìn');

    const sample2 = 'Cuộc sống luôn có cơ hội mới. Đừng quên đăng ký kênh ABC để xem thêm nhé!';
    const res2 = sanitizeChannelOutroCta(sample2, 'Vạn Góc Nhìn');
    expect(res2).toContain('Cuộc sống luôn có cơ hội mới.');
    expect(res2).not.toContain('ABC');
    expect(res2).toContain('Vạn Góc Nhìn');

    const normalSentence = 'Mình hay xem kênh truyền hình cùng ba mỗi tối.';
    expect(sanitizeChannelOutroCta(normalSentence, 'Vạn Góc Nhìn')).toBe(normalSentence);
  });

  it('5. proofreadWhisperTranscriptSegments corrects Whisper homophone/spelling typos and falls back safely', async () => {
    const ingestSvc = new VideoIngestService();
    const inputSegs = buildSegmentsFromTranscript([
      { text: 'Ngèo hèn cũng chẳng ai cho, khi bạn tay trắng chẳng mấy ai chia tay giúp đỡ.', startMs: 0, endMs: 7000 },
      { text: 'Miệng đời lúc nể lúc kinh, hãy sống chọn vẹn cho chính mình.', startMs: 7000, endMs: 14000 },
    ]);

    const fakeLlm = {
      name: 'openai-compatible-llm',
      capabilities: {},
      async generateStructured() {
        return {
          segments: [
            { segmentIndex: 0, text: 'Nghèo hèn cũng chẳng ai cho, khi bạn tay trắng chẳng mấy ai chìa tay giúp đỡ.' },
            { segmentIndex: 1, text: 'Miệng đời lúc nể lúc khinh, hãy sống trọn vẹn cho chính mình.' },
          ],
        };
      },
    };
    const fixed = await ingestSvc.proofreadWhisperTranscriptSegments(inputSegs, fakeLlm as never, 'Vạn Góc Nhìn');
    expect(fixed[0]!.text).toContain('Nghèo hèn');
    expect(fixed[0]!.text).toContain('chìa tay giúp đỡ');
    expect(fixed[1]!.text).toContain('lúc khinh');
    expect(fixed[1]!.text).toContain('trọn vẹn');

    // Mismatched segment count falls back to original
    const badLlm = {
      name: 'openai-compatible-llm',
      capabilities: {},
      async generateStructured() {
        return { segments: [{ segmentIndex: 0, text: 'Only one' }] };
      },
    };
    const fallback = await ingestSvc.proofreadWhisperTranscriptSegments(inputSegs, badLlm as never, 'Vạn Góc Nhìn');
    expect(fallback).toEqual(inputSegs);
  });

  it('6. KEEP_TRANSCRIPT script is preserved by ProductionPipelineService even if SCRIPT_GENERATION re-runs', async () => {
    const { ProductionPipelineService } = await import('../src/services/production-pipeline-service.js');
    const { MockTestImageProvider } = await import('../src/adapters/image-provider.js');
    const { MockTestTtsProvider } = await import('../src/adapters/tts-provider.js');
    const { FasterWhisperAlignmentAdapter } = await import('../src/adapters/speech-alignment-provider.js');
    const { writeFileSync, mkdirSync } = await import('node:fs');

    const ctx = createDatabase(join(dir, 'test.db'));
    try {
      runMigrations(ctx.sqlite);
      const jobSvc = new JobService(ctx.db, ctx.sqlite);
      const fp = jobSvc.createFanpageConfig({
        slug: 'vgn',
        brandName: 'Vạn Góc Nhìn',
        slogan: 'Một thế giới, muôn cách nhìn.',
        characterReferencePath: 'dynamic',
        styleProfile: {},
        voiceProvider: 'edge-tts',
        voiceId: 'vi-VN-NamMinhNeural',
        voiceRate: '+0%',
        layoutConfig: { width: 1080, height: 1920 },
        musicPolicy: {},
      });
      const { job } = jobSvc.createReelJob({
        fanpageId: fp.id,
        topic: 'Lời thoại gốc cần giữ nguyên',
        idempotencyKey: 'keep-transcript-retry-test',
      });
      const claimed = jobSvc.claimNextJob('worker-test');
      expect(claimed).not.toBeNull();

      let llmCalls = 0;
      const mockLlm = new MockTestLlmProvider(() => {
        llmCalls += 1;
        return {};
      });
      const ingestSvc = new VideoIngestService();
      const segments = buildSegmentsFromTranscript([
        { text: 'Câu gốc một giữ nguyên hoàn toàn.', startMs: 0, endMs: 5000 },
        { text: 'Câu gốc hai không bị viết lại.', startMs: 5000, endMs: 10000 },
      ]);
      const content = await ingestSvc.buildVerbatimScriptContent({
        topicHint: 'Lời thoại gốc cần giữ nguyên',
        transcribed: { fullTranscript: segments.map((s) => s.text).join(' '), segments, durationSeconds: 10 },
        llmProvider: mockLlm,
      });
      const scriptSvc = new ScriptService(ctx.db, ctx.sqlite, mockLlm);
      const saved = scriptSvc.saveDraftScriptContent(job.id, content);

      const jobOutDir = join(dir, 'out', job.id);
      mkdirSync(jobOutDir, { recursive: true });
      // Simulate checkpoint where SCRIPT_GENERATION was NOT in completedStages (e.g. after Start lại)
      writeFileSync(
        join(jobOutDir, 'pipeline-checkpoint.json'),
        JSON.stringify({
          jobId: job.id,
          completedStages: ['TOPIC_INPUT'],
          stageDurationsMs: {},
          sourceVideoMode: 'KEEP_TRANSCRIPT',
          scriptVersionId: saved.scriptVersion.id,
          scriptContent: saved.content,
        }),
        'utf-8',
      );

      const pipeline = new ProductionPipelineService(ctx.db, ctx.sqlite, {
        llm: mockLlm,
        imageGen: new MockTestImageProvider(async () => ({ assetPath: '', width: 1280, height: 720, modelVersion: 'm' })),
        tts: new MockTestTtsProvider(async () => ({ filePath: '', durationSeconds: 10, checksum: 'c' })),
        speechAlignment: new FasterWhisperAlignmentAdapter(),
        readiness: [
          { role: 'LLM', providerName: 'mock-test-llm', tier: 'MOCK', commercialLicensed: true, notes: 'mock' },
          { role: 'IMAGE_GEN', providerName: 'mock-test-image', tier: 'MOCK', commercialLicensed: true, notes: 'mock' },
          { role: 'TTS', providerName: 'mock-test-tts', tier: 'MOCK', commercialLicensed: true, notes: 'mock' },
          { role: 'SPEECH_ALIGNMENT', providerName: 'faster-whisper-local', tier: 'MOCK', commercialLicensed: true, notes: 'mock' },
        ],
      });

      const res = await pipeline.runJob({
        jobId: job.id,
        workerId: 'worker-test',
        leaseGeneration: claimed!.leaseGeneration,
        mode: 'MOCK',
        topicInput: { topic: 'Lời thoại gốc cần giữ nguyên', tone: 'thoughtful-empathetic' },
        mood: 'REFLECTIVE',
        availableMusicTracks: [],
        outputDir: jobOutDir,
        stopAfterStage: 'SCRIPT_QUALITY_VALIDATION',
      });

      expect(llmCalls).toBe(0); // Never called LLM to write a new script
      expect(res.checkpoint.scriptVersionId).toBe(saved.scriptVersion.id);
      expect(res.checkpoint.scriptContent?.segments.map((s) => s.text)).toEqual(segments.map((s) => s.text));
    } finally {
      ctx.sqlite.close();
    }
  });
});
