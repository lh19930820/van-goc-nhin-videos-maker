import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs, reelJobs, sceneRecords, scriptVersions } from '../src/db/schema.js';
import { LOCKED_VGN_VOICE, SpeechAlignmentResult } from '../src/domain/audio-schemas.js';
import { HookTitle } from '../src/domain/hook-title-schemas.js';
import { ScriptContent } from '../src/domain/script-schemas.js';
import { Storyboard } from '../src/domain/storyboard-schemas.js';
import { CoverGenerator } from '../src/engine/cover-generator.js';
import { FinalRenderService } from '../src/services/final-render-service.js';
import { HookTitleService } from '../src/services/hook-title-service.js';
import { SceneAssemblyService } from '../src/services/scene-assembly-service.js';

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    proc.stderr.on('data', (c: Buffer) => {
      err += c.toString('utf-8');
    });
    proc.on('error', reject);
    proc.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}: ${err.slice(-400)}`)),
    );
  });
}

async function countBrightPixelsInTopZone(videoPath: string, timestampS: number): Promise<number> {
  return countBrightPixelsInRect(videoPath, timestampS, 'crop=1080:240:0:360');
}

async function countBrightPixelsInSubZone(videoPath: string, timestampS: number): Promise<number> {
  return countBrightPixelsInRect(videoPath, timestampS, 'crop=1080:160:0:1270');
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

function makeScript(): ScriptContent {
  return {
    title: 'Im lặng trong mối quan hệ',
    topic: 'Im lặng trong mối quan hệ',
    coreMessage: 'Im lặng kéo dài có thể làm khoảng cách giữa hai người ngày càng lớn.',
    hook: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
    body: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
    ending: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
    estimatedDurationSeconds: 16,
    totalWordCount: 56,
    language: 'vi',
    tone: 'thoughtful-empathetic',
    contentWarnings: [],
    factualClaims: [],
    segments: [
      {
        segmentIndex: 0,
        text: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
        estimatedDurationSeconds: 5,
        purpose: 'HOOK',
      },
      {
        segmentIndex: 1,
        text: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
        estimatedDurationSeconds: 6,
        purpose: 'DEVELOPMENT',
      },
      {
        segmentIndex: 2,
        text: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
        estimatedDurationSeconds: 5,
        purpose: 'ENDING',
      },
    ],
  };
}

function makeAlignment(): SpeechAlignmentResult {
  return {
    audioAssetId: 'aa-fix',
    scriptVersionId: 'sv-fix',
    alignmentProvider: 'faster-whisper-local',
    modelVersion: 'faster-whisper-small',
    alignmentLevel: 'SEGMENT_LEVEL',
    segments: [
      {
        segmentIndex: 0,
        text: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
        startTime: 0.0,
        endTime: 4.4,
      },
      {
        segmentIndex: 1,
        text: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
        startTime: 5.22,
        endTime: 10.04,
      },
      {
        segmentIndex: 2,
        text: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
        startTime: 10.94,
        endTime: 15.02,
      },
    ],
  };
}

describe('Phase 7E Critical Fix — Hook Title in Final Render', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-hook-fix-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('requires valid HookTitle, rejects cover mismatch, preserves all 3 text layers, and renders 4-timestamp contact sheet', async () => {
    const dbPath = join(tempDir, 'hook-fix.sqlite');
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
          characterReferencePath:
            'assets/characters/official/reference/official-character-reference.jpg',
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
          id: 'job-7e-hook-fix',
          fanpageId: 'fp-1',
          idempotencyKey: 'idem-7e-hook-fix',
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
          id: 'sv-fix',
          jobId: 'job-7e-hook-fix',
          version: 1,
          title: script.title,
          narrationVi: script.hook,
          subtitleText: script.hook,
          estimatedDurationS: 16.0,
          isApproved: true,
          providerName: 'test',
          promptVersion: 'v1',
          inputHash: 'hash-sv-fix',
          createdAt: now,
        })
        .run();

      const vcDir = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test');
      const durations = [3.2, 3.2, 3.2, 3.4, 3.0];
      const sb: Storyboard = {
        storyboardVersion: 1,
        jobId: 'job-7e-hook-fix',
        scriptVersionId: 'sv-fix',
        characterProfileId: 'concept-a-official-v1',
        totalScenes: 5,
        estimatedDurationSeconds: 16.0,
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
            id: `sr-fix-${s.sceneIndex}`,
            jobId: 'job-7e-hook-fix',
            scriptVersionId: 'sv-fix',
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

      const outDir = join(process.cwd(), 'assets', 'experiments', 'phase7e-hook-fix');
      const asmSvc = new SceneAssemblyService(db, sqlite);
      const asmRes = await asmSvc.assemble({
        jobId: 'job-7e-hook-fix',
        scriptVersionId: 'sv-fix',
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
        scriptVersionId: 'sv-fix',
        script,
      }).recommended;

      const coverMeta = await new CoverGenerator().generate({
        videoVersionId: 'vv-pending',
        hookTitle: hook,
        sceneImagePath: join(vcDir, 'scene-01.jpg'),
        outputDir: join(outDir, 'cover'),
      });

      const finalSvc = new FinalRenderService(db, sqlite);

      // 1. Rejects missing/empty HookTitle
      await expect(
        finalSvc.renderFinal({
          jobId: 'job-7e-hook-fix',
          scriptVersionId: 'sv-fix',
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
          hookTitle: undefined as unknown as HookTitle,
        }),
      ).rejects.toThrow();

      // 2. Rejects mismatched CoverMetadata
      await expect(
        finalSvc.renderFinal({
          jobId: 'job-7e-hook-fix',
          scriptVersionId: 'sv-fix',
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
          coverMetadata: { ...coverMeta, sourceScriptVersionId: 'sv-other' },
        }),
      ).rejects.toThrow(/CoverHookMismatchError/);

      // 3. Valid render with all 3 layers (HookTitle + Narration Subtitles + EmphasisText)
      const res = await finalSvc.renderFinal({
        jobId: 'job-7e-hook-fix',
        scriptVersionId: 'sv-fix',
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
        coverMetadata: coverMeta,
        subtitleOptions: {
          emphasisOverlays: [
            {
              text: 'CHIA SẺ',
              startTime: 11.0,
              endTime: 13.5,
              x: 540,
              y: 440,
              motion: 'fade',
              speedPxPerSec: 0,
            },
          ],
        },
      });

      // Verify Hook Title (0-1.2s) and Narration Subtitles (>=1.2s) never overlap:
      // 0.5s: Hook Title visible, Subtitles absent
      // 1.5s, 2.8s, 4.0s: Hook Title gone, Subtitles visible
      expect(hook.displayDuration).toBe(1.2);

      const p05 = await countBrightPixelsInTopZone(res.outputPath, 0.5);
      const p15 = await countBrightPixelsInTopZone(res.outputPath, 1.5);
      const p28 = await countBrightPixelsInTopZone(res.outputPath, 2.8);
      const p40 = await countBrightPixelsInTopZone(res.outputPath, 4.0);

      const sub05 = await countBrightPixelsInSubZone(res.outputPath, 0.5);
      const sub15 = await countBrightPixelsInSubZone(res.outputPath, 1.5);
      const sub28 = await countBrightPixelsInSubZone(res.outputPath, 2.8);
      const sub40 = await countBrightPixelsInSubZone(res.outputPath, 4.0);

      expect(p05).toBeGreaterThan(2000);
      expect(p15).toBe(0);
      expect(p28).toBe(0);
      expect(p40).toBe(0);

      expect(sub05).toBe(0);
      expect(sub15).toBeGreaterThan(1000);
      expect(sub28).toBeGreaterThan(1000);
      expect(sub40).toBeGreaterThan(1000);

      // Extract 4 frames & build contact sheet
      const timestamps = [0.5, 1.5, 2.8, 4.0];
      const framePaths: string[] = [];
      for (const t of timestamps) {
        const fp = join(outDir, `frame-${t}s.png`);
        await runFfmpeg([
          '-y',
          '-ss',
          String(t),
          '-i',
          res.outputPath,
          '-frames:v',
          '1',
          fp,
        ]);
        expect(existsSync(fp)).toBe(true);
        framePaths.push(fp);
      }

      const sheetPath = join(outDir, 'hook-timing-contact-sheet.png');
      await runFfmpeg([
        '-y',
        '-i',
        framePaths[0]!,
        '-i',
        framePaths[1]!,
        '-i',
        framePaths[2]!,
        '-i',
        framePaths[3]!,
        '-filter_complex',
        '[0:v][1:v][2:v][3:v]hstack=inputs=4,scale=1600:-1[out]',
        '-map',
        '[out]',
        sheetPath,
      ]);
      expect(existsSync(sheetPath)).toBe(true);
      expect(statSync(sheetPath).size).toBeGreaterThan(10000);
    } finally {
      sqlite.close();
    }
  }, 120000);
});
