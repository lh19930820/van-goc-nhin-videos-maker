import { existsSync, statSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FasterWhisperAlignmentAdapter } from '../src/adapters/speech-alignment-provider.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs, reelJobs, sceneRecords, scriptVersions } from '../src/db/schema.js';
import { LOCKED_VGN_VOICE } from '../src/domain/audio-schemas.js';
import { Storyboard } from '../src/domain/storyboard-schemas.js';
import { VideoOutputValidator } from '../src/engine/video-output-validator.js';
import { NarrationSubtitleService } from '../src/services/narration-subtitle-service.js';
import { SceneAssemblyService } from '../src/services/scene-assembly-service.js';

const EXPECTED_SCRIPT =
  'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ. ' +
  'Nhưng có những điều, nếu cứ giữ mãi trong lòng, sẽ khiến khoảng cách giữa hai người ngày càng lớn. ' +
  'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.';

describe('Phase 7D.1 — Real Vietnamese Speech Alignment', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-align-7d1-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('rejects missing audio file cleanly without falling back to fake timestamps', async () => {
    const adapter = new FasterWhisperAlignmentAdapter({ modelSize: 'small' });
    await expect(
      adapter.align({
        audioPath: join(tempDir, 'nonexistent.mp3'),
        expectedText: EXPECTED_SCRIPT,
      }),
    ).rejects.toThrow(/Audio file not found/);
  });

  it('runs real faster-whisper alignment on vi-VN-NamMinhNeural MP3 and renders synced diagnostic MP4', async () => {
    const audioPath = join(
      process.cwd(),
      'assets',
      'experiments',
      'voice-test',
      'edge-tts__vi-VN-NamMinhNeural__default.mp3',
    );
    expect(existsSync(audioPath)).toBe(true);

    const adapter = new FasterWhisperAlignmentAdapter({ modelSize: 'small' });
    const { result: alignment, audioDurationS, languageProbability } = await adapter.alignDetailed({
      audioPath,
      audioAssetId: 'aa-real-7d1',
      scriptVersionId: 'sv-real-7d1',
      expectedText: EXPECTED_SCRIPT,
    });

    expect(alignment.alignmentProvider).toBe('faster-whisper-local');
    expect(alignment.modelVersion).toBe('faster-whisper-small');
    expect(alignment.alignmentLevel).toBe('WORD_LEVEL');
    expect(languageProbability).toBeGreaterThan(0.8);
    expect(audioDurationS).toBeGreaterThan(15.0);
    expect(alignment.segments.length).toBeGreaterThanOrEqual(3);

    // Verify all timestamps are within audioDurationS and monotonic
    let prevWordEnd = 0;
    for (const seg of alignment.segments) {
      expect(seg.startTime).toBeGreaterThanOrEqual(0);
      expect(seg.endTime).toBeLessThanOrEqual(audioDurationS + 0.1);
      expect(seg.words?.length).toBeGreaterThan(0);
      for (const w of seg.words ?? []) {
        expect(w.startTime).toBeGreaterThanOrEqual(prevWordEnd - 0.05);
        expect(w.endTime).toBeGreaterThan(w.startTime);
        expect(w.endTime).toBeLessThanOrEqual(audioDurationS + 0.1);
        prevWordEnd = w.endTime;
      }
    }

    const fullTranscript = alignment.segments.map((s) => s.text).join(' ');
    expect(fullTranscript).toContain('im lặng');
    expect(fullTranscript).toContain('chia sẻ');

    // Render new diagnostic MP4 with real alignment timestamps
    const dbPath = join(tempDir, '7d1-real.sqlite');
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
          id: 'job-7d1-real',
          fanpageId: 'fp-1',
          idempotencyKey: 'idem-7d1-real',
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
          id: 'sv-real-7d1',
          jobId: 'job-7d1-real',
          version: 1,
          title: 'Im lặng',
          narrationVi: EXPECTED_SCRIPT,
          subtitleText: EXPECTED_SCRIPT,
          estimatedDurationS: 16.0,
          isApproved: true,
          providerName: 'test',
          promptVersion: 'v1',
          inputHash: 'hash-sv-7d1',
          createdAt: now,
        })
        .run();

      const vcDir = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test');
      const durations = [3.2, 3.2, 3.2, 3.4, 3.0];
      const sb: Storyboard = {
        storyboardVersion: 1,
        jobId: 'job-7d1-real',
        scriptVersionId: 'sv-real-7d1',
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
            id: `sr-7d1-${s.sceneIndex}`,
            jobId: 'job-7d1-real',
            scriptVersionId: 'sv-real-7d1',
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

      const pocDir = join(process.cwd(), 'assets', 'experiments', 'phase7d1-poc');
      const asmSvc = new SceneAssemblyService(db, sqlite);
      const asmRes = await asmSvc.assemble({
        jobId: 'job-7d1-real',
        scriptVersionId: 'sv-real-7d1',
        storyboardVersionId: 'sb-v1',
        storyboard: sb,
        outputDir: pocDir,
      });

      const narSvc = new NarrationSubtitleService(db, sqlite);
      const muxRes = await narSvc.integrate({
        jobId: 'job-7d1-real',
        scriptVersionId: 'sv-real-7d1',
        storyboardVersionId: 'sb-v1',
        sourceVideoPath: asmRes.outputPath,
        timeline: asmRes.timeline,
        audioPath,
        alignment,
        outputDir: pocDir,
      });

      const validator = new VideoOutputValidator();
      const check = await validator.validate(
        muxRes.outputPath,
        { ...asmRes.timeline, totalDuration: muxRes.syncPlan.targetVideoDurationS },
        { width: 1080, height: 1920, fps: 30, checkBlackFrames: true, durationToleranceS: 0.6 },
      );
      expect(check.valid).toBe(true);
      expect(check.audioStatus).toBe('INTEGRATED');
      expect(statSync(muxRes.outputPath).size).toBeGreaterThan(10000);

      await writeFile(
        join(pocDir, 'real-alignment-output.json'),
        JSON.stringify(alignment, null, 2),
        'utf-8',
      );
    } finally {
      sqlite.close();
    }
  }, 120000);
});
