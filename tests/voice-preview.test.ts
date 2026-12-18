import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockTestTtsProvider } from '../src/adapters/tts-provider.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { reelJobs } from '../src/db/schema.js';
import {
  AVAILABLE_VIETNAMESE_VOICES,
  VOICE_PREVIEW_SAMPLE_TEXT,
  VoicePreviewService,
} from '../src/services/voice-preview-service.js';
import { ReviewDashboardServer } from '../src/ui/review-server.js';
import { renderTopicInputPageHtml } from '../src/ui/topic-input-page.js';

const REAL_SAMPLE_MP3 = join(
  process.cwd(),
  'assets',
  'generated',
  'audio',
);

describe('Vietnamese AI Voice Preview', () => {
  let dir: string;
  let fixtureMp3: string;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vgn-voice-preview-'));
    // Generate a real 1-second silent/tone MP3 fixture using ffmpeg so validateAudioFile passes
    fixtureMp3 = join(dir, 'fixture.mp3');
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    await promisify(execFile)('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=1',
      '-c:a',
      'libmp3lame',
      '-q:a',
      '5',
      fixtureMp3,
    ]);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('1. VoicePreviewService generates once, caches by voiceId+text+rate, and rejects unknown voiceIds', async () => {
    const cacheDir = join(dir, 'cache');
    const mockTts = new MockTestTtsProvider(async (_callIdx, input) => {
      copyFileSync(fixtureMp3, input.outputPath);
      const { createHash } = await import('node:crypto');
      const { readFileSync } = await import('node:fs');
      const checksum = createHash('sha256').update(readFileSync(input.outputPath)).digest('hex');
      return { filePath: input.outputPath, durationSeconds: 1, checksum };
    });

    const svc = new VoicePreviewService(mockTts, cacheDir);
    expect(svc.getSampleText()).toBe(VOICE_PREVIEW_SAMPLE_TEXT);
    expect(svc.getVoices().map((v) => v.voiceId)).toEqual([
      'vi-VN-NamMinhNeural',
      'vi-VN-HoaiMyNeural',
      'vieneu:Thái Sơn',
      'vieneu:Adam',
    ]);

    const first = await svc.generateOrGetPreview('vi-VN-HoaiMyNeural');
    expect(first.cacheHit).toBe(false);
    expect(first.voice.voiceId).toBe('vi-VN-HoaiMyNeural');
    expect(mockTts.calls).toBe(1);

    const second = await svc.generateOrGetPreview('vi-VN-HoaiMyNeural');
    expect(second.cacheHit).toBe(true);
    expect(second.filePath).toBe(first.filePath);
    expect(mockTts.calls).toBe(1); // Reused cache without regenerating

    const third = await svc.generateOrGetPreview('vi-VN-NamMinhNeural');
    expect(third.cacheHit).toBe(false);
    expect(third.voice.voiceId).toBe('vi-VN-NamMinhNeural');
    expect(mockTts.calls).toBe(2);

    await expect(svc.generateOrGetPreview('vi-VN-FakeVoice')).rejects.toThrow(/không hợp lệ/i);
    void REAL_SAMPLE_MP3;
  });

  it('2. GET /api/voices and GET /api/voices/preview/:voiceId do not create video jobs', async () => {
    const ctx = createDatabase(join(dir, 'test.db'));
    try {
      runMigrations(ctx.sqlite);
      const mockTts = new MockTestTtsProvider(async (_callIdx, input) => {
        copyFileSync(fixtureMp3, input.outputPath);
        const { createHash } = await import('node:crypto');
        const { readFileSync } = await import('node:fs');
        const checksum = createHash('sha256').update(readFileSync(input.outputPath)).digest('hex');
        return { filePath: input.outputPath, durationSeconds: 1, checksum };
      });
      const previewSvc = new VoicePreviewService(mockTts, join(dir, 'cache'));
      const server = new ReviewDashboardServer(
        ctx.db,
        ctx.sqlite,
        new Map(),
        undefined,
        undefined,
        undefined,
        previewSvc,
      );

      let listCode = 0;
      let listBody = '';
      await server.dispatch(
        { method: 'GET', url: '/api/voices', headers: {} } as never,
        {
          writeHead(c: number) { listCode = c; },
          end(chunk?: string) { listBody += chunk ?? ''; },
        } as never,
      );
      expect(listCode).toBe(200);
      const parsed = JSON.parse(listBody) as { sampleText: string; voices: Array<{ voiceId: string }> };
      expect(parsed.sampleText).toBe(VOICE_PREVIEW_SAMPLE_TEXT);
      expect(parsed.voices).toHaveLength(AVAILABLE_VIETNAMESE_VOICES.length);

      // Unknown voice returns 400
      let badCode = 0;
      await server.dispatch(
        { method: 'GET', url: '/api/voices/preview/unknown-voice', headers: {} } as never,
        { writeHead(c: number) { badCode = c; }, end() {} } as never,
      );
      expect(badCode).toBe(400);

      // Preview does NOT create any reel_jobs row
      expect(ctx.db.select().from(reelJobs).all()).toHaveLength(0);
    } finally {
      ctx.sqlite.close();
    }
  });

  it('3. TopicInputPage renders separate voice selection radios and preview/replay/stop controls', () => {
    const html = renderTopicInputPageHtml({
      fanpageId: 'fp-1',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      jobs: [],
    });
    expect(html).toContain('Nam Minh');
    expect(html).toContain('Hoài My');
    expect(html).toContain('Thái Sơn');
    expect(html).toContain('Adam');
    expect(html).toContain('▶ Nghe thử');
    expect(html).toContain('↻ Phát lại');
    expect(html).toContain('■ Dừng');
    expect(html).toContain('data-preview-toggle="vi-VN-NamMinhNeural"');
    expect(html).toContain('data-preview-toggle="vi-VN-HoaiMyNeural"');
    expect(html).toContain('data-preview-toggle="vieneu:Thái Sơn"');
    expect(html).toContain('data-preview-toggle="vieneu:Adam"');
    expect(html).toContain('chưa xác minh quyền thương mại');
    expect(html).toContain('Apache 2.0');
    expect(html).toContain(VOICE_PREVIEW_SAMPLE_TEXT);
  });

  it('4. VoiceIdSchema validates all 4 voices and RoutingTtsAdapter routes vieneu:* cleanly', async () => {
    const { VoiceIdSchema } = await import('../src/domain/audio-schemas.js');
    const { deriveVoiceProfileForStyle } = await import('../src/domain/production-context.js');
    const { RoutingTtsAdapter } = await import('../src/adapters/tts-provider.js');

    expect(VoiceIdSchema.safeParse('vi-VN-NamMinhNeural').success).toBe(true);
    expect(VoiceIdSchema.safeParse('vi-VN-HoaiMyNeural').success).toBe(true);
    expect(VoiceIdSchema.safeParse('vieneu:Thái Sơn').success).toBe(true);
    expect(VoiceIdSchema.safeParse('vieneu:Adam').success).toBe(true);
    expect(VoiceIdSchema.safeParse('vi-VN-FakeVoice').success).toBe(false);

    expect(deriveVoiceProfileForStyle('EMOTIONAL', 'vieneu:Thái Sơn').rate).toBe('+5%');
    expect(deriveVoiceProfileForStyle('DEEP_THOUGHT', 'vieneu:Thái Sơn').rate).toBe('+10%');
    expect(deriveVoiceProfileForStyle('SURPRISING', 'vieneu:Adam').voiceId).toBe('vieneu:Adam');
    expect(deriveVoiceProfileForStyle('SURPRISING', 'vieneu:Adam').rate).toBe('+12%');
    expect(deriveVoiceProfileForStyle('EMOTIONAL', 'vi-VN-NamMinhNeural').rate).toBe('+5%');

    const routed: string[] = [];
    const router = new RoutingTtsAdapter(
      new MockTestTtsProvider(async (_i, inp) => {
        routed.push(`edge:${inp.voiceId}`);
        return { filePath: inp.outputPath, durationSeconds: 1, checksum: 'c1' };
      }),
      new MockTestTtsProvider(async (_i, inp) => {
        routed.push(`vieneu:${inp.voiceId}`);
        return { filePath: inp.outputPath, durationSeconds: 1, checksum: 'c2' };
      }),
    );
    await router.synthesize({ text: 'test', voiceId: 'vi-VN-HoaiMyNeural', rate: '+10%', outputPath: join(dir, 'a.mp3') });
    await router.synthesize({ text: 'test', voiceId: 'vieneu:Thái Sơn', rate: '+0%', outputPath: join(dir, 'b.mp3') });
    expect(routed).toEqual(['edge:vi-VN-HoaiMyNeural', 'vieneu:vieneu:Thái Sơn']);
  });
});

