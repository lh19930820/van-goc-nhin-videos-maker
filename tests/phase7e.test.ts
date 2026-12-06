import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { audioAssets, fanpageConfigs, qcReports, reelJobs, sceneRecords, scriptVersions, videoVersions } from '../src/db/schema.js';
import { LOCKED_VGN_VOICE, SpeechAlignmentResult } from '../src/domain/audio-schemas.js';
import { MusicAssetMetadata } from '../src/domain/music-schemas.js';
import { ScriptContent } from '../src/domain/script-schemas.js';
import { Storyboard } from '../src/domain/storyboard-schemas.js';
import { FinalVideoQualityValidator } from '../src/engine/final-video-quality-validator.js';
import { FinalRenderService } from '../src/services/final-render-service.js';
import { HookTitleService } from '../src/services/hook-title-service.js';
import { MusicLibraryService } from '../src/services/music-library-service.js';
import { MusicSelectionService } from '../src/services/music-selection-service.js';
import { SceneAssemblyService } from '../src/services/scene-assembly-service.js';

function createAmbientTestWav(outputPath: string, durationS = 20): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=220:sample_rate=44100:duration=${durationS}`,
        '-af',
        'volume=0.25',
        outputPath,
      ],
      { stdio: 'ignore' },
    );
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg wav ${code}`))));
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
    audioAssetId: 'aa-7e',
    scriptVersionId: 'sv-7e',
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

describe('Phase 7E — Background Music, Audio Mixing & Final Quality Control', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-final-7e-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('MusicLibraryService rejects UNVERIFIED tracks and SHA-256 mismatches', async () => {
    const wavPath = join(tempDir, 'ambient-check.wav');
    await createAmbientTestWav(wavPath, 5);
    const sha = createHash('sha256').update(readFileSync(wavPath)).digest('hex');

    const lib = new MusicLibraryService();
    await expect(
      lib.registerTrack({
        assetId: 'mus-unverified',
        filename: 'ambient-check.wav',
        filePath: wavPath,
        durationS: 5,
        format: 'wav',
        mood: 'REFLECTIVE',
        genre: 'ambient',
        source: 'local-test',
        licenseInfo: 'Unverified',
        licenseStatus: 'UNVERIFIED',
        sha256: sha,
      }),
    ).rejects.toThrow(/UNVERIFIED/);

    await expect(
      lib.registerTrack({
        assetId: 'mus-bad-sha',
        filename: 'ambient-check.wav',
        filePath: wavPath,
        durationS: 5,
        format: 'wav',
        mood: 'REFLECTIVE',
        genre: 'ambient',
        source: 'local-test',
        licenseInfo: 'Internal synth test',
        licenseStatus: 'INTERNAL_TEST',
        sha256: '0'.repeat(64),
      }),
    ).rejects.toThrow(/SHA-256 mismatch/);
  });

  it('MusicSelectionService deterministically selects mood match or falls back to NARRATION_ONLY', () => {
    const selector = new MusicSelectionService();
    const script = makeScript();

    const none = selector.select({
      script,
      mood: 'REFLECTIVE',
      videoDurationS: 16,
      availableTracks: [],
    });
    expect(none.mode).toBe('NARRATION_ONLY');
    expect(none.selectedTrack).toBeNull();

    const track: MusicAssetMetadata = {
      assetId: 'mus-calm-1',
      filename: 'calm.wav',
      filePath: 'calm.wav',
      durationS: 20,
      format: 'wav',
      mood: 'REFLECTIVE',
      genre: 'ambient',
      source: 'local-test',
      licenseInfo: 'Internal test',
      licenseStatus: 'INTERNAL_TEST',
      sha256: 'a'.repeat(64),
    };

    const chosen = selector.select({
      script,
      mood: 'REFLECTIVE',
      videoDurationS: 16,
      availableTracks: [track],
    });
    expect(chosen.mode).toBe('NARRATION_WITH_MUSIC');
    expect(chosen.selectedTrack?.assetId).toBe('mus-calm-1');
    expect(chosen.targetVolumeDb).toBe(-24);
  });

  it('renders 2 final diagnostic MP4s (with music & narration-only), runs FinalVideoQualityValidator, and persists to SQLite', async () => {
    const pocDir = join(process.cwd(), 'assets', 'experiments', 'phase7e-poc');
    const musicPath = join(tempDir, 'test-ambient-reflective.wav');
    await createAmbientTestWav(musicPath, 20);
    const musicSha = createHash('sha256').update(readFileSync(musicPath)).digest('hex');

    const lib = new MusicLibraryService();
    const registeredTrack = await lib.registerTrack({
      assetId: 'mus-synth-reflective-01',
      filename: 'test-ambient-reflective.wav',
      filePath: musicPath,
      durationS: 20,
      format: 'pcm_s16le',
      mood: 'REFLECTIVE',
      genre: 'ambient-sine',
      source: 'ffmpeg-lavfi-internal-test',
      licenseInfo: 'Synthesized locally for internal Phase 7E test only',
      licenseStatus: 'INTERNAL_TEST',
      sha256: musicSha,
    });

    const dbPath = join(tempDir, '7e-final.sqlite');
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
          id: 'job-7e-final',
          fanpageId: 'fp-1',
          idempotencyKey: 'idem-7e-final',
          topic: 'Im lặng trong mối quan hệ',
          status: 'RUNNING',
          lockedBy: 'worker-7e',
          leaseGeneration: 1,
          currentStage: 'FINAL_RENDER_QC',
          configSnapshotJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const script = makeScript();
      db.insert(scriptVersions)
        .values({
          id: 'sv-7e',
          jobId: 'job-7e-final',
          version: 1,
          title: script.title,
          narrationVi: script.hook,
          subtitleText: script.hook,
          estimatedDurationS: 16.0,
          isApproved: true,
          providerName: 'test',
          promptVersion: 'v1',
          inputHash: 'hash-sv-7e',
          createdAt: now,
        })
        .run();

      const vcDir = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test');
      const durations = [3.2, 3.2, 3.2, 3.4, 3.0];
      const sb: Storyboard = {
        storyboardVersion: 1,
        jobId: 'job-7e-final',
        scriptVersionId: 'sv-7e',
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
            id: `sr-7e-${s.sceneIndex}`,
            jobId: 'job-7e-final',
            scriptVersionId: 'sv-7e',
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

      const asmSvc = new SceneAssemblyService(db, sqlite);
      const asmRes = await asmSvc.assemble({
        jobId: 'job-7e-final',
        scriptVersionId: 'sv-7e',
        storyboardVersionId: 'sb-v1',
        storyboard: sb,
        outputDir: pocDir,
        workerId: 'worker-7e',
        leaseGeneration: 1,
      });

      const narrationPath = join(
        process.cwd(),
        'assets',
        'experiments',
        'voice-test',
        'edge-tts__vi-VN-NamMinhNeural__default.mp3',
      );
      const hook = new HookTitleService().generateCandidates({
        scriptVersionId: 'sv-7e',
        script,
      }).recommended;

      const finalSvc = new FinalRenderService(db, sqlite);

      // 1. With licensed test music + ducking
      const resMusic = await finalSvc.renderFinal({
        jobId: 'job-7e-final',
        scriptVersionId: 'sv-7e',
        storyboardVersionId: 'sb-v1',
        script,
        mood: 'REFLECTIVE',
        sourceVideoPath: asmRes.outputPath,
        timeline: asmRes.timeline,
        narrationPath,
        narrationDurationS: 16.008,
        alignment: makeAlignment(),
        availableMusicTracks: [registeredTrack],
        outputDir: pocDir,
        hookTitle: hook,
        enableDucking: true,
        workerId: 'worker-7e',
        leaseGeneration: 1,
      });

      expect(resMusic.deduplicated).toBe(false);
      expect(resMusic.musicDecision.mode).toBe('NARRATION_WITH_MUSIC');
      expect(resMusic.qcReport.status).not.toBe('VALIDATION_ERROR');
      expect(resMusic.qcReport.video?.width).toBe(1080);
      expect(resMusic.qcReport.video?.height).toBe(1920);
      expect(resMusic.qcReport.audio?.codec).toBe('aac');
      expect(resMusic.qcReport.loudness.maxVolumeDb).toBeLessThan(0);
      expect(existsSync(resMusic.outputPath)).toBe(true);
      expect(statSync(resMusic.outputPath).size).toBeGreaterThan(10000);

      // Deduplication check
      const resDedup = await finalSvc.renderFinal({
        jobId: 'job-7e-final',
        scriptVersionId: 'sv-7e',
        storyboardVersionId: 'sb-v1',
        script,
        mood: 'REFLECTIVE',
        sourceVideoPath: asmRes.outputPath,
        timeline: asmRes.timeline,
        narrationPath,
        narrationDurationS: 16.008,
        alignment: makeAlignment(),
        availableMusicTracks: [registeredTrack],
        outputDir: pocDir,
        hookTitle: hook,
        enableDucking: true,
        workerId: 'worker-7e',
        leaseGeneration: 1,
      });
      expect(resDedup.deduplicated).toBe(true);
      expect(resDedup.videoVersionId).toBe(resMusic.videoVersionId);

      // 2. Narration-only fallback
      const resNarOnly = await finalSvc.renderFinal({
        jobId: 'job-7e-final',
        scriptVersionId: 'sv-7e',
        storyboardVersionId: 'sb-v1',
        script,
        mood: 'REFLECTIVE',
        sourceVideoPath: asmRes.outputPath,
        timeline: asmRes.timeline,
        narrationPath,
        narrationDurationS: 16.008,
        alignment: makeAlignment(),
        availableMusicTracks: [],
        outputDir: pocDir,
        hookTitle: hook,
        workerId: 'worker-7e',
        leaseGeneration: 1,
      });
      expect(resNarOnly.musicDecision.mode).toBe('NARRATION_ONLY');
      expect(resNarOnly.qcReport.status).not.toBe('VALIDATION_ERROR');
      expect(existsSync(resNarOnly.outputPath)).toBe(true);

      // Verify DB rows
      expect(db.select().from(audioAssets).all()).toHaveLength(1);
      expect(db.select().from(qcReports).all()).toHaveLength(2);
      expect(db.select().from(videoVersions).all()).toHaveLength(3); // v1 assembly, v2 music, v3 narration-only

      // Stale worker fencing check
      await expect(
        finalSvc.renderFinal({
          jobId: 'job-7e-final',
          scriptVersionId: 'sv-7e',
          storyboardVersionId: 'sb-v1',
          script,
          mood: 'REFLECTIVE',
          sourceVideoPath: asmRes.outputPath,
          timeline: asmRes.timeline,
          narrationPath,
          narrationDurationS: 16.008,
          alignment: makeAlignment(),
          availableMusicTracks: [],
          outputDir: pocDir,
          hookTitle: hook,
          workerId: 'stale-worker',
          leaseGeneration: 99,
        }),
      ).rejects.toThrow(/StaleWorkerFencingError/);

      // Save QC reports JSON for inspection
      await writeFile(
        join(pocDir, 'phase7e-qc-summary.json'),
        JSON.stringify(
          {
            withMusic: { path: resMusic.outputPath, qc: resMusic.qcReport, decision: resMusic.musicDecision },
            narrationOnly: { path: resNarOnly.outputPath, qc: resNarOnly.qcReport, decision: resNarOnly.musicDecision },
          },
          null,
          2,
        ),
        'utf-8',
      );
    } finally {
      sqlite.close();
    }
  }, 150000);
});
