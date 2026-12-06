import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs, reelJobs, scriptVersions, videoVersions } from '../src/db/schema.js';
import { LOCKED_VGN_VOICE, SpeechAlignmentResult } from '../src/domain/audio-schemas.js';
import { NarrationSync } from '../src/engine/narration-sync.js';
import { SubtitleGenerator } from '../src/engine/subtitle-generator.js';
import { Timeline } from '../src/engine/timeline-builder.js';
import { NarrationSubtitleService } from '../src/services/narration-subtitle-service.js';

function makeAlignment(audioAssetId = 'aa-1', scriptVersionId = 'sv-1'): SpeechAlignmentResult {
  return {
    audioAssetId,
    scriptVersionId,
    alignmentProvider: 'test-segment-alignment',
    modelVersion: 'v1',
    alignmentLevel: 'SEGMENT_LEVEL',
    segments: [
      { segmentIndex: 0, text: 'Đôi khi, một lời nói vô tình của cha mẹ', startTime: 0.0, endTime: 3.1 },
      { segmentIndex: 1, text: 'có thể khiến con tổn thương rất lâu.', startTime: 3.2, endTime: 6.4 },
      { segmentIndex: 2, text: 'Đứa trẻ thu mình trong im lặng.', startTime: 6.5, endTime: 9.6 },
      { segmentIndex: 3, text: 'Cho đến khi cha mẹ chịu ngồi xuống, lắng nghe', startTime: 9.7, endTime: 13.0 },
      { segmentIndex: 4, text: 'để hiểu nhau hơn mỗi ngày.', startTime: 13.1, endTime: 15.8 },
    ],
  };
}

function makeTimeline(jobId: string, scriptVersionId: string): Timeline {
  return {
    jobId,
    scriptVersionId,
    storyboardVersion: 1,
    totalDuration: 12.0,
    scenes: [1, 2, 3, 4, 5].map((idx) => ({
      sceneIndex: idx,
      startTime: (idx - 1) * 2.4,
      endTime: idx * 2.4,
      duration: 2.4,
      transitionIn: 'cut',
      transitionOut: idx === 5 ? 'fade_out' : 'cut',
      transitionDurationS: idx === 5 ? 0.3 : 0,
      cameraMotion: 'static',
      animationMode: 'AI_I2V',
      assetReferences: {
        imageAssetPath: `scene-0${idx}.jpg`,
      },
    })),
  };
}

describe('Phase 7D — Narration & Subtitle Synchronization', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-sub-7d-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('SubtitleGenerator builds ASS & SRT from SpeechAlignmentResult with Vietnamese Unicode and safe margins', () => {
    const gen = new SubtitleGenerator();
    const alignment = makeAlignment();

    const ass = gen.toAss(alignment);
    expect(ass).toContain('PlayResX: 1080');
    expect(ass).toContain('PlayResY: 1920');
    expect(ass).toContain(',540,1'); // MarginV = 540 >= 527 safe area
    expect(ass).toContain('Đôi khi, một lời nói vô tình');
    expect(ass).toContain('có thể khiến con tổn thương rất');
    expect(ass).toContain('lâu.');

    const srt = gen.toSrt(alignment);
    expect(srt).toContain('00:00:00,000 --> 00:00:03,100');
    expect(srt).toContain('00:00:13,100 --> 00:00:15,800');

    expect(() => gen.toAss(alignment, { marginV: 400 })).toThrow(/safe bottom margin/i);
  });

  it('SubtitleGenerator rejects negative or overlapping timestamps', () => {
    const gen = new SubtitleGenerator();
    const bad = makeAlignment();
    bad.segments[2]!.startTime = 4.0; // >= prev startTime (3.2) but overlaps prev endTime (6.4)
    expect(() => gen.buildCues(bad)).toThrow(/overlap/i);
  });

  it('NarrationSync pads shorter audio and extends video on overflow without truncating narration', () => {
    const sync = new NarrationSync();
    const tl = makeTimeline('job-1', 'sv-1');
    const alignment = makeAlignment();

    const shortPlan = sync.plan(tl, {
      ...alignment,
      segments: [
        { segmentIndex: 0, text: 'Ngắn gọn.', startTime: 0, endTime: 5.0 },
      ],
    }, 8.0);
    expect(shortPlan.overflowed).toBe(false);
    expect(shortPlan.audioPadToS).toBe(12.0);
    expect(shortPlan.videoExtendS).toBe(0);

    const longPlan = sync.plan(tl, alignment, 16.008, 'EXTEND_VIDEO');
    expect(longPlan.overflowed).toBe(true);
    expect(longPlan.videoExtendS).toBeCloseTo(4.008, 3);
    expect(longPlan.targetVideoDurationS).toBeCloseTo(16.008, 3);

    expect(() => sync.plan(tl, alignment, 16.008, 'REJECT')).toThrow(/NarrationOverflowError/);
  });

  it('integrates real vi-VN-NamMinhNeural MP3 and ASS subtitles into 1080x1920 MP4 PoC and deduplicates', async () => {
    expect(LOCKED_VGN_VOICE.voiceId).toBe('vi-VN-NamMinhNeural');
    expect(LOCKED_VGN_VOICE.rate).toBe('0%');

    const dbPath = join(tempDir, '7d-poc.sqlite');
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
          voiceProvider: LOCKED_VGN_VOICE.provider,
          voiceId: LOCKED_VGN_VOICE.voiceId,
          voiceRate: LOCKED_VGN_VOICE.rate,
          layoutConfigJson: '{}',
          musicPolicyJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      db.insert(reelJobs)
        .values({
          id: 'job-7d-poc',
          fanpageId: 'fp-1',
          idempotencyKey: 'idem-7d-poc',
          topic: 'Lời nói vô tình',
          status: 'RUNNING',
          currentStage: 'NARRATION_SUBTITLE_SYNC',
          configSnapshotJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      db.insert(scriptVersions)
        .values({
          id: 'sv-7d-poc',
          jobId: 'job-7d-poc',
          version: 1,
          title: 'Lời nói vô tình',
          narrationVi: 'Đôi khi, một lời nói vô tình của cha mẹ có thể khiến con tổn thương rất lâu.',
          subtitleText: 'Đôi khi, một lời nói vô tình của cha mẹ có thể khiến con tổn thương rất lâu.',
          estimatedDurationS: 16.0,
          isApproved: true,
          providerName: 'test',
          promptVersion: 'v1',
          inputHash: 'hash-sv-7d-poc',
          createdAt: now,
        })
        .run();

      const sourceVideoPath = join(tempDir, 'source-7d.mp4');
      const { spawn } = await import('node:child_process');
      await new Promise<void>((resolve, reject) => {
        const proc = spawn(
          'ffmpeg',
          [
            '-y',
            '-loop',
            '1',
            '-framerate',
            '30',
            '-i',
            join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test', 'scene-01.jpg'),
            '-t',
            '12',
            '-vf',
            'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x000000,scale=in_range=full:out_range=tv,format=yuv420p',
            '-c:v',
            'libx264',
            '-pix_fmt',
            'yuv420p',
            '-r',
            '30',
            sourceVideoPath,
          ],
          { stdio: 'ignore' },
        );
        proc.on('error', reject);
        proc.on('close', (code) =>
          code === 0 ? resolve() : reject(new Error(`ffmpeg source failed: ${code}`)),
        );
      });
      const audioPath = join(process.cwd(), 'assets', 'experiments', 'voice-test', 'edge-tts__vi-VN-NamMinhNeural__default.mp3');
      const pocOutDir = join(process.cwd(), 'assets', 'experiments', 'phase7d-poc');

      const service = new NarrationSubtitleService(db, sqlite);
      const tl = makeTimeline('job-7d-poc', 'sv-7d-poc');
      const alignment = makeAlignment('aa-7d-poc', 'sv-7d-poc');

      const res1 = await service.integrate({
        jobId: 'job-7d-poc',
        scriptVersionId: 'sv-7d-poc',
        storyboardVersionId: 'sb-v1',
        sourceVideoPath,
        timeline: tl,
        audioPath,
        alignment,
        outputDir: pocOutDir,
      });

      expect(res1.deduplicated).toBe(false);
      expect(existsSync(res1.outputPath)).toBe(true);
      expect(existsSync(res1.assPath)).toBe(true);
      expect(existsSync(res1.srtPath)).toBe(true);
      expect(statSync(res1.outputPath).size).toBeGreaterThan(10000);
      expect(res1.validation.valid).toBe(true);
      expect(res1.validation.audioStatus).toBe('INTEGRATED');
      expect(res1.validation.width).toBe(1080);
      expect(res1.validation.height).toBe(1920);
      expect(res1.validation.fps).toBe(30);
      expect(res1.validation.codec).toBe('h264');
      expect(res1.validation.pixelFormat).toBe('yuv420p');
      expect(res1.validation.durationS).toBeGreaterThan(15.5);

      const assText = readFileSync(res1.assPath, 'utf-8');
      expect(assText).toContain('Đôi khi, một lời nói vô tình');

      const rows = db.select().from(videoVersions).all();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.audioStatus).toBe('INTEGRATED');

      // Retry deduplicates
      const res2 = await service.integrate({
        jobId: 'job-7d-poc',
        scriptVersionId: 'sv-7d-poc',
        storyboardVersionId: 'sb-v1',
        sourceVideoPath,
        timeline: tl,
        audioPath,
        alignment,
        outputDir: pocOutDir,
      });
      expect(res2.deduplicated).toBe(true);
      expect(res2.videoVersionId).toBe(res1.videoVersionId);
    } finally {
      sqlite.close();
    }
  }, 60000);
});
