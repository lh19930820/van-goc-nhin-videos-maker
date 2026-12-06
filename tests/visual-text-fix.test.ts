import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs, reelJobs, sceneRecords, scriptVersions } from '../src/db/schema.js';
import { LOCKED_VGN_VOICE, SpeechAlignmentResult } from '../src/domain/audio-schemas.js';
import { Storyboard } from '../src/domain/storyboard-schemas.js';
import { SceneQualityValidator } from '../src/engine/scene-quality-validator.js';
import { SubtitleGenerator } from '../src/engine/subtitle-generator.js';
import { TimelineBuilder } from '../src/engine/timeline-builder.js';
import { VideoOutputValidator } from '../src/engine/video-output-validator.js';
import { NarrationSubtitleService } from '../src/services/narration-subtitle-service.js';
import { SceneAssemblyService } from '../src/services/scene-assembly-service.js';

function runFfmpegCmd(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', reject);
    proc.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-400)}`)),
    );
  });
}

function makeStoryboard(jobId: string, scriptVersionId: string): Storyboard {
  const durations = [3.2, 3.2, 3.2, 3.4, 3.0];
  return {
    storyboardVersion: 1,
    jobId,
    scriptVersionId,
    characterProfileId: 'concept-a-official-v1',
    totalScenes: 5,
    estimatedDurationSeconds: 16.0,
    scenes: durations.map((dur, i) => ({
      sceneIndex: i + 1,
      title: `Cảnh ${i + 1}`,
      purpose: i === 0 ? 'Hook' : i === 4 ? 'Outro' : 'Body',
      dialogueText: `Lời thoại cảnh ${i + 1}.`,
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
}

function makeAlignment(audioAssetId: string, scriptVersionId: string): SpeechAlignmentResult {
  return {
    audioAssetId,
    scriptVersionId,
    alignmentProvider: 'diagnostic-segment-alignment',
    modelVersion: 'v1',
    alignmentLevel: 'SEGMENT_LEVEL',
    segments: [
      { segmentIndex: 0, text: 'Đôi khi, một lời nói vô tình của cha mẹ', startTime: 0.0, endTime: 3.1 },
      { segmentIndex: 1, text: 'có thể khiến con tổn thương rất lâu.', startTime: 3.2, endTime: 6.3 },
      { segmentIndex: 2, text: 'Đứa trẻ thu mình trong im lặng.', startTime: 6.4, endTime: 9.5 },
      { segmentIndex: 3, text: 'Cho đến khi cha mẹ chịu ngồi xuống, lắng nghe', startTime: 9.6, endTime: 12.9 },
      { segmentIndex: 4, text: 'để hiểu nhau hơn mỗi ngày.', startTime: 13.0, endTime: 15.8 },
    ],
  };
}

describe('Critical Fix — Visual Scene Changes & Text/Subtitles Rendering', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-diag-fix-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('detects unintended duplicate scene assets while allowing explicit opt-in', () => {
    const validator = new SceneQualityValidator();
    const builder = new TimelineBuilder();
    const sb = makeStoryboard('job-dup', 'sv-dup');
    const sameImg = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test', 'scene-01.jpg');

    const tl = builder.build(
      sb,
      sb.scenes.map((s) => ({
        sceneIndex: s.sceneIndex,
        durationS: s.estimatedDurationSeconds,
        imageAssetPath: sameImg,
      })),
    );

    const resFail = validator.validate(sb, tl);
    expect(resFail.valid).toBe(false);
    expect(resFail.issues.some((i) => i.code === 'DUPLICATE_SCENE_ASSET')).toBe(true);

    const resAllowed = validator.validate(sb, tl, undefined, undefined, {
      allowRepeatedAssetScenes: [2, 3, 4, 5],
    });
    expect(resAllowed.valid).toBe(true);
  });

  it('keeps ordinary subtitles static and only animates explicit EmphasisTextOverlay', () => {
    const gen = new SubtitleGenerator();
    const alignment = makeAlignment('aa-1', 'sv-1');

    const ass = gen.toAss(alignment, {
      emphasisOverlays: [
        {
          text: 'LỜI NÓI VÔ TÌNH',
          startTime: 0.2,
          endTime: 2.8,
          x: 540,
          y: 440,
          motion: 'fade',
          speedPxPerSec: 0,
        },
        {
          text: 'CHÚ Ý',
          startTime: 3.5,
          endTime: 5.5,
          x: 700,
          y: 440,
          motion: 'scroll_left',
          speedPxPerSec: 80,
        },
      ],
    });

    const defaultLines = ass.split('\n').filter((l) => l.startsWith('Dialogue: 0,'));
    expect(defaultLines).toHaveLength(5);
    expect(defaultLines.every((l) => !l.includes('\\move('))).toBe(true);

    const emphasisLines = ass.split('\n').filter((l) => l.startsWith('Dialogue: 1,'));
    expect(emphasisLines).toHaveLength(2);
    expect(emphasisLines[0]).toContain('\\fad(200,200)');
    expect(emphasisLines[1]).toContain('\\move(700,440,540,440)');
  });

  it('renders 5-scene diagnostic MP4 with distinct scene visuals, Vietnamese ASS subtitles, contact sheet, and timing report', async () => {
    const dbPath = join(tempDir, 'diag.sqlite');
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
          id: 'job-diag',
          fanpageId: 'fp-1',
          idempotencyKey: 'idem-diag',
          topic: 'Lời nói vô tình',
          status: 'RUNNING',
          currentStage: 'SCENE_ASSEMBLY',
          configSnapshotJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      db.insert(scriptVersions)
        .values({
          id: 'sv-diag',
          jobId: 'job-diag',
          version: 1,
          title: 'Lời nói vô tình',
          narrationVi: 'Đôi khi, một lời nói vô tình của cha mẹ có thể khiến con tổn thương rất lâu.',
          subtitleText: 'Đôi khi, một lời nói vô tình của cha mẹ có thể khiến con tổn thương rất lâu.',
          estimatedDurationS: 16.0,
          isApproved: true,
          providerName: 'test',
          promptVersion: 'v1',
          inputHash: 'hash-sv-diag',
          createdAt: now,
        })
        .run();

      const vcDir = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test');
      const sb = makeStoryboard('job-diag', 'sv-diag');

      for (const s of sb.scenes) {
        db.insert(sceneRecords)
          .values({
            id: `sr-diag-${s.sceneIndex}`,
            jobId: 'job-diag',
            scriptVersionId: 'sv-diag',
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

      const diagDir = join(process.cwd(), 'assets', 'experiments', 'diagnostic-7c4-fix');
      const assemblySvc = new SceneAssemblyService(db, sqlite);
      const asmRes = await assemblySvc.assemble({
        jobId: 'job-diag',
        scriptVersionId: 'sv-diag',
        storyboardVersionId: 'sb-v1',
        storyboard: sb,
        outputDir: diagDir,
        sceneOverrides: [
          { sceneIndex: 1, cameraMotion: 'zoom_in' },
          { sceneIndex: 2, cameraMotion: 'pan' },
          { sceneIndex: 3, cameraMotion: 'static' },
          { sceneIndex: 4, cameraMotion: 'zoom_out' },
          { sceneIndex: 5, cameraMotion: 'zoom_in', transitionOut: 'fade_out' },
        ],
      });

      const sqv = new SceneQualityValidator();
      expect(sqv.validate(sb, asmRes.timeline).valid).toBe(true);

      const audioPath = join(
        process.cwd(),
        'assets',
        'experiments',
        'voice-test',
        'edge-tts__vi-VN-NamMinhNeural__default.mp3',
      );
      const alignment = makeAlignment('aa-diag', 'sv-diag');
      const narSvc = new NarrationSubtitleService(db, sqlite);
      const muxRes = await narSvc.integrate({
        jobId: 'job-diag',
        scriptVersionId: 'sv-diag',
        storyboardVersionId: 'sb-v1',
        sourceVideoPath: asmRes.outputPath,
        timeline: asmRes.timeline,
        audioPath,
        alignment,
        outputDir: diagDir,
        subtitleOptions: {
          emphasisOverlays: [
            {
              text: 'LỜI NÓI VÔ TÌNH',
              startTime: 0.2,
              endTime: 2.8,
              x: 540,
              y: 440,
              motion: 'fade',
              speedPxPerSec: 0,
            },
          ],
        },
      });

      const validator = new VideoOutputValidator();
      const check = await validator.validate(
        muxRes.outputPath,
        { ...asmRes.timeline, totalDuration: muxRes.syncPlan.targetVideoDurationS },
        { width: 1080, height: 1920, fps: 30, checkBlackFrames: true, durationToleranceS: 0.6 },
      );
      expect(check.valid).toBe(true);
      expect(check.unexpectedBlackSegments).toBe(0);
      expect(check.audioStatus).toBe('INTEGRATED');

      // Extract 1 frame at the midpoint of each of the 5 scenes & verify visuals actually change
      const sampleTimes = [1.6, 4.8, 8.0, 11.2, 14.5];
      const framePaths: string[] = [];
      const frameHashes: string[] = [];
      for (let i = 0; i < sampleTimes.length; i++) {
        const fp = join(diagDir, `scene-frame-${i + 1}.png`);
        await runFfmpegCmd([
          '-y',
          '-ss',
          String(sampleTimes[i]),
          '-i',
          muxRes.outputPath,
          '-frames:v',
          '1',
          fp,
        ]);
        expect(existsSync(fp)).toBe(true);
        framePaths.push(fp);
        frameHashes.push(createHash('sha256').update(readFileSync(fp)).digest('hex'));
      }
      // Every scene frame must be visually distinct from the others
      expect(new Set(frameHashes).size).toBe(5);

      // Build 5-panel contact sheet
      const contactSheetPath = join(diagDir, 'scene-contact-sheet.png');
      await runFfmpegCmd([
        '-y',
        '-i',
        framePaths[0]!,
        '-i',
        framePaths[1]!,
        '-i',
        framePaths[2]!,
        '-i',
        framePaths[3]!,
        '-i',
        framePaths[4]!,
        '-filter_complex',
        '[0:v][1:v][2:v][3:v][4:v]hstack=inputs=5,scale=1620:-1[out]',
        '-map',
        '[out]',
        contactSheetPath,
      ]);
      expect(existsSync(contactSheetPath)).toBe(true);
      expect(statSync(contactSheetPath).size).toBeGreaterThan(10000);

      // Write subtitle timing report
      const timingReportPath = join(diagDir, 'subtitle-timing-report.json');
      await writeFile(
        timingReportPath,
        JSON.stringify(
          {
            sourceAlignmentProvider: alignment.alignmentProvider,
            voice: LOCKED_VGN_VOICE,
            videoPath: muxRes.outputPath,
            cues: alignment.segments.map((seg, idx) => ({
              sceneIndex: idx + 1,
              text: seg.text,
              startTime: seg.startTime,
              endTime: seg.endTime,
            })),
          },
          null,
          2,
        ),
        'utf-8',
      );
      expect(existsSync(timingReportPath)).toBe(true);
    } finally {
      sqlite.close();
    }
  }, 90000);
});
