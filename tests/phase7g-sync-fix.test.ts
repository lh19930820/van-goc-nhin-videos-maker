import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs, reelJobs, sceneRecords, scriptVersions } from '../src/db/schema.js';
import { LOCKED_VGN_VOICE, SpeechAlignmentResult } from '../src/domain/audio-schemas.js';
import { ScriptContent } from '../src/domain/script-schemas.js';
import { Storyboard } from '../src/domain/storyboard-schemas.js';
import { FinalRenderService } from '../src/services/final-render-service.js';
import { HookTitleService } from '../src/services/hook-title-service.js';
import { MusicLibraryService } from '../src/services/music-library-service.js';
import { SceneAssemblyService } from '../src/services/scene-assembly-service.js';

function runFfmpeg(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    proc.stderr.on('data', (c: Buffer) => {
      err += c.toString('utf-8');
    });
    proc.on('error', reject);
    proc.on('close', (code) =>
      code === 0 ? resolve(err) : reject(new Error(`ffmpeg ${code}: ${err.slice(-500)}`)),
    );
  });
}

async function countBrightPixelsInRect(
  videoPath: string,
  timestampS: number,
  cropFilter: string,
): Promise<number> {
  const raw = await new Promise<Buffer>((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      [
        '-v',
        'quiet',
        '-ss',
        String(timestampS),
        '-i',
        videoPath,
        '-vf',
        cropFilter,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        'pipe:1',
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const chunks: Buffer[] = [];
    proc.stdout.on('data', (c: Buffer) => chunks.push(c));
    proc.on('error', reject);
    proc.on('close', (code) =>
      code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg raw ${code}`)),
    );
  });

  let bright = 0;
  for (let i = 0; i < raw.length; i += 3) {
    if (raw[i]! > 200 && raw[i + 1]! > 200 && raw[i + 2]! > 200) {
      bright++;
    }
  }
  return bright;
}

async function measureAudioMeanDbInWindow(
  videoPath: string,
  startS: number,
  endS: number,
): Promise<number> {
  const stderr = await runFfmpeg([
    '-i',
    videoPath,
    '-af',
    `atrim=start=${startS}:end=${endS},volumedetect`,
    '-f',
    'null',
    '-',
  ]);
  const m = stderr.match(/mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
  return m ? Number(m[1]) : -91;
}

function makeScript(): ScriptContent {
  return {
    title: 'Im lặng trong mối quan hệ',
    topic: 'Im lặng trong mối quan hệ',
    coreMessage: 'Im lặng kéo dài làm khoảng cách lớn hơn.',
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
      { segmentIndex: 0, text: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.', estimatedDurationSeconds: 3.2, purpose: 'HOOK' },
      { segmentIndex: 1, text: 'Nhưng có những điều nếu cứ giữ mãi trong lòng', estimatedDurationSeconds: 3.2, purpose: 'DEVELOPMENT' },
      { segmentIndex: 2, text: 'sẽ khiến khoảng cách giữa hai người ngày càng lớn.', estimatedDurationSeconds: 3.2, purpose: 'DEVELOPMENT' },
      { segmentIndex: 3, text: 'Cho đến khi ta chịu ngồi xuống lắng nghe', estimatedDurationSeconds: 3.4, purpose: 'TURNING_POINT' },
      { segmentIndex: 4, text: 'một lời chia sẻ chân thành còn quý giá hơn lời xin lỗi.', estimatedDurationSeconds: 3.0, purpose: 'ENDING' },
    ],
  };
}

function makeAlignment(): SpeechAlignmentResult {
  return {
    audioAssetId: 'aa-sync',
    scriptVersionId: 'sv-sync',
    alignmentProvider: 'faster-whisper-local',
    modelVersion: 'faster-whisper-small',
    alignmentLevel: 'SEGMENT_LEVEL',
    segments: [
      { segmentIndex: 0, text: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.', startTime: 0.0, endTime: 4.4 },
      { segmentIndex: 1, text: 'Nhưng có những điều nếu cứ giữ mãi trong lòng', startTime: 5.22, endTime: 7.6 },
      { segmentIndex: 2, text: 'sẽ khiến khoảng cách giữa hai người ngày càng lớn.', startTime: 7.7, endTime: 10.04 },
      { segmentIndex: 3, text: 'Cho đến khi ta chịu ngồi xuống lắng nghe', startTime: 10.94, endTime: 13.0 },
      { segmentIndex: 4, text: 'một lời chia sẻ chân thành còn quý giá hơn lời xin lỗi.', startTime: 13.1, endTime: 15.02 },
    ],
  };
}

describe('Phase 7G Critical Sync Fix — 1.2s Hook Silence & A/V/Subtitle Alignment', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-sync-fix-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('keeps narration silent during 0-1.2s Hook, starts narration+subtitles at 1.2s, and renders 6-timestamp contact sheet', async () => {
    const dbPath = join(tempDir, 'sync.sqlite');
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
          id: 'job-sync-fix',
          fanpageId: 'fp-1',
          idempotencyKey: 'idem-sync-fix',
          topic: 'Im lặng trong mối quan hệ',
          status: 'RUNNING',
          currentStage: 'FINAL_RENDER_QC',
          configSnapshotJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const script = makeScript();
      db.insert(scriptVersions)
        .values({
          id: 'sv-sync',
          jobId: 'job-sync-fix',
          version: 1,
          title: script.title,
          narrationVi: script.hook,
          subtitleText: script.hook,
          estimatedDurationS: 16,
          isApproved: true,
          createdAt: now,
        })
        .run();

      const vcDir = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test');
      const durations = [3.2, 3.2, 3.2, 3.4, 3.0];
      const sb: Storyboard = {
        storyboardVersion: 1,
        jobId: 'job-sync-fix',
        scriptVersionId: 'sv-sync',
        characterProfileId: 'concept-a-official-v1',
        totalScenes: 5,
        estimatedDurationSeconds: 16,
        scenes: durations.map((dur, i) => ({
          sceneIndex: i + 1,
          title: `Cảnh ${i + 1}`,
          purpose: i === 0 ? 'Hook' : i === 4 ? 'Outro' : 'Body',
          dialogueText: `Cảnh ${i + 1}.`,
          sourceSegmentIndexes: [i + 1],
          estimatedDurationSeconds: dur,
          visualDescription: `Phân cảnh ${i + 1}`,
          characterAction: 'idle_breathing',
          characterExpression: 'Tự nhiên',
          cameraDirection: 'Medium',
          backgroundDescription: 'Nền tối ấm',
          lightingDescription: 'Ánh sáng vàng dịu',
          animationMode: 'AI_I2V',
          animationPrompt: `Scene ${i + 1}`,
          transitionToNext: 'cut',
          continuityNotes: 'Stickman Concept A',
        })),
      };

      for (const s of sb.scenes) {
        db.insert(sceneRecords)
          .values({
            id: `sr-sync-${s.sceneIndex}`,
            jobId: 'job-sync-fix',
            scriptVersionId: 'sv-sync',
            sceneIndex: s.sceneIndex,
            narrationSegment: s.dialogueText,
            durationS: s.estimatedDurationSeconds,
            animationMode: s.animationMode,
            imagePrompt: s.animationPrompt,
            imageAssetPath: join(vcDir, `scene-0${s.sceneIndex}.jpg`),
            clipAssetPath: null,
            providerUsed: 'imagen-3',
            status: 'COMPLETED',
            createdAt: now,
            updatedAt: now,
          })
          .run();
      }

      const outDir = join(process.cwd(), 'assets', 'experiments', 'phase7g-sync-fix');
      const asmSvc = new SceneAssemblyService(db, sqlite);
      const asmRes = await asmSvc.assemble({
        jobId: 'job-sync-fix',
        scriptVersionId: 'sv-sync',
        storyboardVersionId: 'sb-v1',
        storyboard: sb,
        outputDir: outDir,
      });

      const narrationPath = join(
        process.cwd(),
        'assets',
        'experiments',
        'voice-test',
        'edge-tts__vi-VN-NamMinhNeural__default.mp3',
      );
      const hook = new HookTitleService().generateCandidates({
        scriptVersionId: 'sv-sync',
        script,
      }).recommended;
      expect(hook.displayDuration).toBe(1.2);

      const finalSvc = new FinalRenderService(db, sqlite);

      // 1. Narration-only mode
      const narOnly = await finalSvc.renderFinal({
        jobId: 'job-sync-fix',
        scriptVersionId: 'sv-sync',
        storyboardVersionId: 'sb-v1',
        script,
        mood: 'REFLECTIVE',
        sourceVideoPath: asmRes.outputPath,
        timeline: asmRes.timeline,
        narrationPath,
        narrationDurationS: 16.008,
        alignment: makeAlignment(),
        availableMusicTracks: [],
        outputDir: outDir,
        hookTitle: hook,
      });

      // Audio during 0-1.15s MUST be silent (< -60 dB), and active after 1.3s (> -35 dB)
      const meanDbOpening = await measureAudioMeanDbInWindow(narOnly.outputPath, 0.0, 1.15);
      const meanDbSpoken = await measureAudioMeanDbInWindow(narOnly.outputPath, 1.3, 5.0);
      expect(meanDbOpening).toBeLessThan(-60);
      expect(meanDbSpoken).toBeGreaterThan(-35);

      // Visual & subtitle checks at 0.5s, 1.0s, 1.3s, 2.0s, 8.0s, 16.0s
      const topCrop = 'crop=1080:240:0:360';
      const subCrop = 'crop=1080:160:0:1270';

      expect(await countBrightPixelsInRect(narOnly.outputPath, 0.5, topCrop)).toBeGreaterThan(2000);
      expect(await countBrightPixelsInRect(narOnly.outputPath, 0.5, subCrop)).toBe(0);

      expect(await countBrightPixelsInRect(narOnly.outputPath, 1.0, topCrop)).toBeGreaterThan(2000);
      expect(await countBrightPixelsInRect(narOnly.outputPath, 1.0, subCrop)).toBe(0);

      expect(await countBrightPixelsInRect(narOnly.outputPath, 1.3, topCrop)).toBe(0);
      expect(await countBrightPixelsInRect(narOnly.outputPath, 1.3, subCrop)).toBeGreaterThan(1000);

      expect(await countBrightPixelsInRect(narOnly.outputPath, 2.0, topCrop)).toBe(0);
      expect(await countBrightPixelsInRect(narOnly.outputPath, 2.0, subCrop)).toBeGreaterThan(1000);

      expect(await countBrightPixelsInRect(narOnly.outputPath, 8.0, subCrop)).toBeGreaterThan(800);
      expect(await countBrightPixelsInRect(narOnly.outputPath, 16.0, subCrop)).toBeGreaterThan(800);

      // 2. Background-music mode
      const wavPath = join(tempDir, 'bg-sync.wav');
      await runFfmpeg([
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=220:sample_rate=44100:duration=20',
        '-af',
        'volume=0.2',
        wavPath,
      ]);
      const sha = createHash('sha256').update(readFileSync(wavPath)).digest('hex');
      const lib = new MusicLibraryService();
      const track = await lib.registerTrack({
        assetId: 'mus-sync-test',
        filename: 'bg-sync.wav',
        filePath: wavPath,
        durationS: 20,
        format: 'pcm_s16le',
        mood: 'REFLECTIVE',
        genre: 'ambient',
        source: 'local-test',
        licenseInfo: 'Internal test',
        licenseStatus: 'INTERNAL_TEST',
        sha256: sha,
      });

      const withMusic = await finalSvc.renderFinal({
        jobId: 'job-sync-fix',
        scriptVersionId: 'sv-sync',
        storyboardVersionId: 'sb-v1',
        script,
        mood: 'REFLECTIVE',
        sourceVideoPath: asmRes.outputPath,
        timeline: asmRes.timeline,
        narrationPath,
        narrationDurationS: 16.008,
        alignment: makeAlignment(),
        availableMusicTracks: [track],
        outputDir: outDir,
        hookTitle: hook,
      });
      expect(withMusic.musicDecision.mode).toBe('NARRATION_WITH_MUSIC');
      expect(withMusic.qcReport.status).not.toBe('VALIDATION_ERROR');
      expect(statSync(withMusic.outputPath).size).toBeGreaterThan(10000);

      // Build 6-timestamp contact sheet from narOnly
      const stamps = [0.5, 1.0, 1.3, 2.0, 8.0, 16.0];
      const frames: string[] = [];
      for (const t of stamps) {
        const fp = join(outDir, `sync-${t}s.png`);
        await runFfmpeg(['-y', '-ss', String(t), '-i', narOnly.outputPath, '-frames:v', '1', fp]);
        expect(existsSync(fp)).toBe(true);
        frames.push(fp);
      }

      const sheetPath = join(outDir, 'sync-6-timestamp-contact-sheet.png');
      await runFfmpeg([
        '-y',
        '-i',
        frames[0]!,
        '-i',
        frames[1]!,
        '-i',
        frames[2]!,
        '-i',
        frames[3]!,
        '-i',
        frames[4]!,
        '-i',
        frames[5]!,
        '-filter_complex',
        '[0:v][1:v][2:v][3:v][4:v][5:v]hstack=inputs=6,scale=1800:-1[out]',
        '-map',
        '[out]',
        sheetPath,
      ]);
      expect(existsSync(sheetPath)).toBe(true);
    } finally {
      sqlite.close();
    }
  }, 150000);
});
