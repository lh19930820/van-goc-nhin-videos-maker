import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { VGN_REEL_LAYOUT_V1 } from '../src/config/reel-layout.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs, reelJobs, sceneRecords, scriptVersions } from '../src/db/schema.js';
import { LOCKED_VGN_VOICE, SpeechAlignmentResult } from '../src/domain/audio-schemas.js';
import { HookTitleSchema } from '../src/domain/hook-title-schemas.js';
import { ScriptContent } from '../src/domain/script-schemas.js';
import { Storyboard } from '../src/domain/storyboard-schemas.js';
import { SubtitleGenerator } from '../src/engine/subtitle-generator.js';
import { HookTitleService } from '../src/services/hook-title-service.js';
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
    audioAssetId: 'aa-7d3',
    scriptVersionId: 'sv-7d3',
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

describe('Phase 7D.3 — Curiosity Hook Title System', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-hook-7d3-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('generates 5 script-grounded Vietnamese hook candidates across all 5 styles within safe layout bounds', () => {
    const svc = new HookTitleService();
    const res = svc.generateCandidates({
      scriptVersionId: 'sv-7d3',
      script: makeScript(),
      preferredStyle: 'CURIOSITY',
    });

    expect(res.candidates).toHaveLength(5);
    expect(res.candidates.map((c) => c.style)).toEqual([
      'CURIOSITY',
      'SHOCK',
      'CONTRAST',
      'EMOTIONAL',
      'CONTROVERSIAL',
    ]);
    expect(res.recommended.style).toBe('CURIOSITY');

    for (const c of res.candidates) {
      expect(c.displayDuration).toBeGreaterThanOrEqual(0.8);
      expect(c.displayDuration).toBeLessThanOrEqual(1.5);
      expect(c.lineCount).toBeLessThanOrEqual(3);
      // Must stay strictly above mainPanel.y (656px) so Stickman Concept A is never obscured
      expect(c.position.y).toBeLessThan(VGN_REEL_LAYOUT_V1.mainPanel.y);
      expect(c.position.y).toBeGreaterThanOrEqual(360);
    }

    // Reject displayDuration > 3.0s
    expect(() =>
      HookTitleSchema.parse({ ...res.recommended, displayDuration: 4.5 }),
    ).toThrow();
  });

  it('keeps HookTitle, Narration Subtitles, and Emphasis Text as separate ASS layers without continuous scroll', () => {
    const hookSvc = new HookTitleService();
    const hook = hookSvc.generateCandidates({
      scriptVersionId: 'sv-7d3',
      script: makeScript(),
    }).recommended;

    const subGen = new SubtitleGenerator();
    const ass = subGen.toAss(makeAlignment(), {
      hookTitle: hook,
      emphasisOverlays: [
        {
          text: 'GIỮ GÌN',
          startTime: 3.0,
          endTime: 4.5,
          x: 540,
          y: 440,
          motion: 'fade',
          speedPxPerSec: 0,
        },
      ],
    });

    const layer0 = ass.split('\n').filter((l) => l.startsWith('Dialogue: 0,'));
    const layer1 = ass.split('\n').filter((l) => l.startsWith('Dialogue: 1,'));
    const layer2 = ass.split('\n').filter((l) => l.startsWith('Dialogue: 2,'));

    expect(layer0).toHaveLength(3);
    expect(layer1).toHaveLength(1);
    expect(layer2).toHaveLength(1);
    expect(layer2[0]).toContain('HookTitle');
    expect(layer2[0]).toContain('0:00:00.00,0:00:01.20');
  });

  it('renders diagnostic MP4s with 3 hook styles and builds a 3-panel contact sheet', async () => {
    const dbPath = join(tempDir, '7d3-hook.sqlite');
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
          id: 'job-7d3',
          fanpageId: 'fp-1',
          idempotencyKey: 'idem-7d3',
          topic: 'Im lặng trong mối quan hệ',
          status: 'RUNNING',
          currentStage: 'NARRATION_SUBTITLE_SYNC',
          configSnapshotJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      db.insert(scriptVersions)
        .values({
          id: 'sv-7d3',
          jobId: 'job-7d3',
          version: 1,
          title: 'Im lặng',
          narrationVi: makeScript().hook,
          subtitleText: makeScript().hook,
          estimatedDurationS: 16.0,
          isApproved: true,
          providerName: 'test',
          promptVersion: 'v1',
          inputHash: 'hash-sv-7d3',
          createdAt: now,
        })
        .run();

      const vcDir = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test');
      const durations = [3.2, 3.2, 3.2, 3.4, 3.0];
      const sb: Storyboard = {
        storyboardVersion: 1,
        jobId: 'job-7d3',
        scriptVersionId: 'sv-7d3',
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
            id: `sr-7d3-${s.sceneIndex}`,
            jobId: 'job-7d3',
            scriptVersionId: 'sv-7d3',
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

      const pocDir = join(process.cwd(), 'assets', 'experiments', 'phase7d3-poc');
      const asmSvc = new SceneAssemblyService(db, sqlite);
      const asmRes = await asmSvc.assemble({
        jobId: 'job-7d3',
        scriptVersionId: 'sv-7d3',
        storyboardVersionId: 'sb-v1',
        storyboard: sb,
        outputDir: pocDir,
      });

      const audioPath = join(
        process.cwd(),
        'assets',
        'experiments',
        'voice-test',
        'edge-tts__vi-VN-NamMinhNeural__default.mp3',
      );
      const hookSvc = new HookTitleService();
      const candidates = hookSvc.generateCandidates({
        scriptVersionId: 'sv-7d3',
        script: makeScript(),
      }).candidates;

      const stylesToRender = [candidates[0]!, candidates[2]!, candidates[3]!]; // CURIOSITY, CONTRAST, EMOTIONAL
      const narSvc = new NarrationSubtitleService(db, sqlite);
      const framePaths: string[] = [];

      for (let i = 0; i < stylesToRender.length; i++) {
        const hook = stylesToRender[i]!;
        const muxRes = await narSvc.integrate({
          jobId: 'job-7d3',
          scriptVersionId: 'sv-7d3',
          storyboardVersionId: 'sb-v1',
          sourceVideoPath: asmRes.outputPath,
          timeline: asmRes.timeline,
          audioPath,
          alignment: makeAlignment(),
          outputDir: pocDir,
          subtitleOptions: { hookTitle: hook },
        });
        expect(muxRes.validation.valid).toBe(true);

        const fp = join(pocDir, `hook-${hook.style.toLowerCase()}.png`);
        await runFfmpegCmd([
          '-y',
          '-ss',
          '0.5',
          '-i',
          muxRes.outputPath,
          '-frames:v',
          '1',
          fp,
        ]);
        expect(existsSync(fp)).toBe(true);
        framePaths.push(fp);
      }

      const contactSheetPath = join(pocDir, 'hook-styles-contact-sheet.png');
      await runFfmpegCmd([
        '-y',
        '-i',
        framePaths[0]!,
        '-i',
        framePaths[1]!,
        '-i',
        framePaths[2]!,
        '-filter_complex',
        '[0:v][1:v][2:v]hstack=inputs=3,scale=1350:-1[out]',
        '-map',
        '[out]',
        contactSheetPath,
      ]);
      expect(existsSync(contactSheetPath)).toBe(true);
      expect(statSync(contactSheetPath).size).toBeGreaterThan(10000);
    } finally {
      sqlite.close();
    }
  }, 150000);
});
