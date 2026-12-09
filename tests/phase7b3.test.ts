import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { MockTestLlmProvider } from '../src/adapters/llm-provider.js';
import { MockTestSpeechAlignmentProvider } from '../src/adapters/speech-alignment-provider.js';
import { MockTestTtsProvider } from '../src/adapters/tts-provider.js';
import {
  LOCKED_VGN_VOICE,
  SpeechAlignmentResultSchema,
  TtsRequestSchema
} from '../src/domain/audio-schemas.js';
import { ScriptContent } from '../src/domain/script-schemas.js';
import { ProviderError } from '../src/ports/providers.js';
import { JobService } from '../src/services/job-service.js';
import { NarrationService, validateAudioFile } from '../src/services/narration-service.js';
import { ScriptService } from '../src/services/script-service.js';

const REAL_SAMPLE_MP3 = resolve('assets/experiments/voice-test/edge-tts__vi-VN-NamMinhNeural__default.mp3');

function makeScript(): ScriptContent {
  return {
    title: 'Im Lặng Không Phải Lúc Nào Cũng Tốt',
    topic: 'Im lặng trong mối quan hệ',
    coreMessage: 'Chia sẻ chân thành giúp thu hẹp khoảng cách.',
    hook: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
    body: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng, sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
    ending: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
    estimatedDurationSeconds: 16,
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
        text: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng, sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
        estimatedDurationSeconds: 6,
        purpose: 'DEVELOPMENT'
      },
      {
        segmentIndex: 2,
        text: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
        estimatedDurationSeconds: 5,
        purpose: 'ENDING'
      }
    ]
  };
}

describe('Phase 7B.3 — Vietnamese TTS & Speech Alignment', () => {
  let dir: string;
  let ctx: ReturnType<typeof createDatabase>;
  let jobId: string;
  let approvedScriptId: string;
  let draftScriptId: string;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vgn-7b3-'));
    ctx = createDatabase(join(dir, 'test.db'));
    runMigrations(ctx.sqlite);
    const jobSvc = new JobService(ctx.db, ctx.sqlite);
    const fp = jobSvc.createFanpageConfig({
      slug: 'vgn-7b3',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      characterReferencePath: 'assets/characters/official/reference/official-character-reference.jpg',
      styleProfile: {},
      voiceProvider: LOCKED_VGN_VOICE.provider,
      voiceId: LOCKED_VGN_VOICE.voiceId,
      voiceRate: LOCKED_VGN_VOICE.rate,
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: { requireCommercialLicense: true }
    });
    jobId = jobSvc.createReelJob({ fanpageId: fp.id, idempotencyKey: 'k-7b3', topic: 'Im lặng' }).job.id;

    const scriptSvc = new ScriptService(ctx.db, ctx.sqlite, new MockTestLlmProvider(() => makeScript()));
    draftScriptId = (await scriptSvc.generateScript(jobId, { topic: 'Im lặng', targetDurationSeconds: 24, tone: 't' }))
      .scriptVersion.id;
    const v2 = (await scriptSvc.generateScript(jobId, { topic: 'Im lặng', targetDurationSeconds: 24, tone: 't' }))
      .scriptVersion;
    approvedScriptId = scriptSvc.approveScriptVersion(v2.id).id;
  });

  afterEach(() => {
    ctx.sqlite.close();
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // ignore Windows temp lock
    }
  });

  it('1. TtsRequestSchema validates locked voice & rejects empty text or invalid rate', () => {
    expect(
      TtsRequestSchema.safeParse({
        text: 'Xin chào',
        voiceId: LOCKED_VGN_VOICE.voiceId,
        rate: LOCKED_VGN_VOICE.rate,
        language: 'vi-VN'
      }).success
    ).toBe(true);
    expect(TtsRequestSchema.safeParse({ text: '', voiceId: 'v', rate: '0%', language: 'vi-VN' }).success).toBe(false);
    expect(TtsRequestSchema.safeParse({ text: 'Hi', voiceId: 'v', rate: 'fast', language: 'vi-VN' }).success).toBe(false);
  });

  it('2. validateAudioFile verifies real MP3 with ffprobe/ffmpeg and rejects 0-byte or bad checksum', async () => {
    const info = await validateAudioFile(REAL_SAMPLE_MP3);
    expect(info.durationSeconds).toBeGreaterThan(15);
    expect(info.sampleRate).toBeGreaterThan(0);

    const emptyPath = join(dir, 'empty.mp3');
    writeFileSync(emptyPath, '');
    await expect(validateAudioFile(emptyPath)).rejects.toThrow(/empty/);
    await expect(validateAudioFile(REAL_SAMPLE_MP3, 'bad-checksum')).rejects.toThrow(/checksum mismatch/);
  });

  it('3. NarrationService generates audio, rejects unapproved script, retries transient error, and deduplicates', async () => {
    const mockTts = new MockTestTtsProvider((callIdx, input) => {
      if (callIdx === 1) {
        throw new ProviderError('RETRYABLE_TRANSIENT', 'mock-tts', 'ConnectionClosedBeforeAudio 1006');
      }
      copyFileSync(REAL_SAMPLE_MP3, input.outputPath);
      const checksum = createHash('sha256').update(readFileSync(input.outputPath)).digest('hex');
      return { filePath: input.outputPath, durationSeconds: 16.01, checksum };
    });
    const narrationSvc = new NarrationService(ctx.db, ctx.sqlite, mockTts);

    await expect(narrationSvc.generateNarration(jobId, draftScriptId, { outputDir: dir })).rejects.toThrow(
      /must be APPROVED/
    );

    const first = await narrationSvc.generateNarration(jobId, approvedScriptId, {
      outputDir: dir,
      retryPolicy: { maxRetries: 2, timeoutMs: 5000, backoffMs: 1 }
    });
    const second = await narrationSvc.generateNarration(jobId, approvedScriptId, { outputDir: dir });

    expect(mockTts.calls).toBe(2);
    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(true);
    expect(first.audioAsset.voiceId).toBe('vi-VN-NamMinhNeural');
  });

  it('4. SpeechAlignment validates timestamps, rejects out-of-bounds/negative, and fails cleanly when unsupported', async () => {
    const mockTts = new MockTestTtsProvider((_c, input) => {
      copyFileSync(REAL_SAMPLE_MP3, input.outputPath);
      const checksum = createHash('sha256').update(readFileSync(input.outputPath)).digest('hex');
      return { filePath: input.outputPath, durationSeconds: 16.01, checksum };
    });
    const narrationSvc = new NarrationService(ctx.db, ctx.sqlite, mockTts);
    const { audioAsset } = await narrationSvc.generateNarration(jobId, approvedScriptId, { outputDir: dir });

    const alignOk = new MockTestSpeechAlignmentProvider(() => [
      { startMs: 250, endMs: 4450, text: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.' },
      { startMs: 5400, endMs: 10150, text: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng, sẽ khiến khoảng cách giữa hai người ngày càng lớn.' },
      { startMs: 11200, endMs: 15200, text: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.' }
    ]);
    const res = await narrationSvc.alignNarration(audioAsset.id, approvedScriptId, alignOk);
    expect(res.alignmentLevel).toBe('SEGMENT_LEVEL');
    expect(res.segments).toHaveLength(3);

    const alignExceeds = new MockTestSpeechAlignmentProvider(() => [
      { startMs: 0, endMs: 5000, text: 'A' },
      { startMs: 5000, endMs: 10000, text: 'B' },
      { startMs: 10000, endMs: 99000, text: 'C' }
    ]);
    await expect(narrationSvc.alignNarration(audioAsset.id, approvedScriptId, alignExceeds)).rejects.toThrow(
      /exceeds audio duration/
    );

    expect(
      SpeechAlignmentResultSchema.safeParse({
        audioAssetId: 'a1',
        scriptVersionId: 's1',
        alignmentProvider: 'p',
        modelVersion: 'v1',
        alignmentLevel: 'SEGMENT_LEVEL',
        segments: [{ segmentIndex: 0, text: 'Hi', startTime: -1, endTime: 2 }]
      }).success
    ).toBe(false);
  });

  it('5. NarrationService cleans up orphan unrecorded audio file on retry instead of refusing to overwrite', async () => {
    const expectedPath = join(dir, `${approvedScriptId}_v2_${LOCKED_VGN_VOICE.voiceId}.mp3`);
    writeFileSync(expectedPath, 'orphan-incomplete-bytes');

    const mockTts = new MockTestTtsProvider((_c, input) => {
      copyFileSync(REAL_SAMPLE_MP3, input.outputPath);
      const checksum = createHash('sha256').update(readFileSync(input.outputPath)).digest('hex');
      return { filePath: input.outputPath, durationSeconds: 16.01, checksum };
    });
    const narrationSvc = new NarrationService(ctx.db, ctx.sqlite, mockTts);

    const res = await narrationSvc.generateNarration(jobId, approvedScriptId, { outputDir: dir });
    expect(res.deduplicated).toBe(false);
    expect(res.audioAsset.filePath).toBe(expectedPath);
    expect(res.validation.durationSeconds).toBeGreaterThan(15);
  });
});
