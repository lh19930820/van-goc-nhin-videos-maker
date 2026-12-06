import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FasterWhisperAlignmentAdapter } from '../src/adapters/speech-alignment-provider.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs, reelJobs, sceneRecords, scriptVersions } from '../src/db/schema.js';
import { LOCKED_VGN_VOICE, SpeechAlignmentResult } from '../src/domain/audio-schemas.js';
import { Storyboard } from '../src/domain/storyboard-schemas.js';
import { AlignmentQualityValidator } from '../src/engine/alignment-quality-validator.js';
import { SubtitleGenerator } from '../src/engine/subtitle-generator.js';
import { VideoOutputValidator } from '../src/engine/video-output-validator.js';
import { NarrationSubtitleService } from '../src/services/narration-subtitle-service.js';
import { SceneAssemblyService } from '../src/services/scene-assembly-service.js';

const APPROVED_SCRIPT =
  'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ. ' +
  'Nhưng có những điều, nếu cứ giữ mãi trong lòng sẽ khiến khoảng cách giữa hai người ngày càng lớn. ' +
  'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.';

describe('Phase 7D.2 — Alignment Quality & Subtitle Accuracy Hardening', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-align-7d2-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('corrects diacritic/spelling diffs from script while preserving raw ASR and timestamps', () => {
    const validator = new AlignmentQualityValidator(0.7);
    const mockRaw: SpeechAlignmentResult = {
      audioAssetId: 'aa-mock',
      scriptVersionId: 'sv-mock',
      alignmentProvider: 'mock',
      modelVersion: 'v1',
      alignmentLevel: 'WORD_LEVEL',
      segments: [
        {
          segmentIndex: 0,
          text: 'để giữ gình',
          startTime: 0.0,
          endTime: 1.2,
          words: [
            { word: 'để', startTime: 0.0, endTime: 0.3, confidence: 0.99 },
            { word: 'giữ', startTime: 0.3, endTime: 0.6, confidence: 0.96 },
            { word: 'gình', startTime: 0.6, endTime: 1.2, confidence: 0.5 },
          ],
        },
      ],
    };

    const report = validator.analyzeAndCorrect(mockRaw, 'để giữ gìn', 1.5);
    expect(report.rawAsrTranscript).toBe('để giữ gình');
    expect(report.correctedTranscript).toBe('để giữ gìn');
    expect(report.corrections).toHaveLength(1);
    expect(report.corrections[0]!.rawWord).toBe('gình');
    expect(report.corrections[0]!.correctedWord).toBe('gìn');
    expect(report.lowConfidenceWords).toHaveLength(1);
    expect(report.timestampValid).toBe(true);
    // Timestamps must remain untouched
    expect(report.correctedAlignment.segments[0]!.words![2]!.startTime).toBe(0.6);
    expect(report.correctedAlignment.segments[0]!.words![2]!.endTime).toBe(1.2);
  });

  it('flags out-of-bounds and suspiciously short word durations', () => {
    const validator = new AlignmentQualityValidator();
    const bad: SpeechAlignmentResult = {
      audioAssetId: 'aa-bad',
      scriptVersionId: 'sv-bad',
      alignmentProvider: 'mock',
      modelVersion: 'v1',
      alignmentLevel: 'WORD_LEVEL',
      segments: [
        {
          segmentIndex: 0,
          text: 'a b',
          startTime: 0.0,
          endTime: 2.5,
          words: [
            { word: 'a', startTime: 0.0, endTime: 0.02, confidence: 0.9 },
            { word: 'b', startTime: 0.02, endTime: 2.5, confidence: 0.9 },
          ],
        },
      ],
    };

    const report = validator.analyzeAndCorrect(bad, 'a b', 1.0);
    expect(report.timestampValid).toBe(false);
    expect(report.timestampIssues.some((i) => i.code === 'SUSPICIOUSLY_SHORT')).toBe(true);
    expect(report.timestampIssues.some((i) => i.code === 'OUT_OF_AUDIO_BOUNDS')).toBe(true);
  });

  it('audits real NamMinhNeural MP3 raw ASR, corrects spelling from approved script, and renders hardened diagnostic MP4', async () => {
    const audioPath = join(
      process.cwd(),
      'assets',
      'experiments',
      'voice-test',
      'edge-tts__vi-VN-NamMinhNeural__default.mp3',
    );

    const adapter = new FasterWhisperAlignmentAdapter({ modelSize: 'small' });
    // Run raw ASR without initial_prompt to preserve raw recognition for audit
    const { result: rawAlignment, audioDurationS } = await adapter.alignDetailed({
      audioPath,
      audioAssetId: 'aa-7d2',
      scriptVersionId: 'sv-7d2',
      expectedText: '',
    });

    const qualityValidator = new AlignmentQualityValidator(0.7);
    const qualityReport = qualityValidator.analyzeAndCorrect(
      rawAlignment,
      APPROVED_SCRIPT,
      audioDurationS,
    );

    expect(qualityReport.timestampValid).toBe(true);
    expect(qualityReport.rawAsrTranscript.length).toBeGreaterThan(20);
    expect(qualityReport.correctedTranscript).toContain('giữ gìn');
    expect(qualityReport.missingFromAsr).toHaveLength(0);
    expect(qualityReport.extraInAsr).toHaveLength(0);

    const pocDir = join(process.cwd(), 'assets', 'experiments', 'phase7d2-poc');
    const dbPath = join(tempDir, '7d2-hardened.sqlite');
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
          id: 'job-7d2-hardened',
          fanpageId: 'fp-1',
          idempotencyKey: 'idem-7d2-hardened',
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
          id: 'sv-7d2',
          jobId: 'job-7d2-hardened',
          version: 1,
          title: 'Im lặng',
          narrationVi: APPROVED_SCRIPT,
          subtitleText: APPROVED_SCRIPT,
          estimatedDurationS: 16.0,
          isApproved: true,
          providerName: 'test',
          promptVersion: 'v1',
          inputHash: 'hash-sv-7d2',
          createdAt: now,
        })
        .run();

      const vcDir = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test');
      const durations = [3.2, 3.2, 3.2, 3.4, 3.0];
      const sb: Storyboard = {
        storyboardVersion: 1,
        jobId: 'job-7d2-hardened',
        scriptVersionId: 'sv-7d2',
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
            id: `sr-7d2-${s.sceneIndex}`,
            jobId: 'job-7d2-hardened',
            scriptVersionId: 'sv-7d2',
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
        jobId: 'job-7d2-hardened',
        scriptVersionId: 'sv-7d2',
        storyboardVersionId: 'sb-v1',
        storyboard: sb,
        outputDir: pocDir,
      });

      const narSvc = new NarrationSubtitleService(db, sqlite);
      const muxRes = await narSvc.integrate({
        jobId: 'job-7d2-hardened',
        scriptVersionId: 'sv-7d2',
        storyboardVersionId: 'sb-v1',
        sourceVideoPath: asmRes.outputPath,
        timeline: asmRes.timeline,
        audioPath,
        alignment: qualityReport.correctedAlignment,
        outputDir: pocDir,
      });

      const outValidator = new VideoOutputValidator();
      const check = await outValidator.validate(
        muxRes.outputPath,
        { ...asmRes.timeline, totalDuration: muxRes.syncPlan.targetVideoDurationS },
        { width: 1080, height: 1920, fps: 30, checkBlackFrames: true, durationToleranceS: 0.6 },
      );
      expect(check.valid).toBe(true);
      expect(check.audioStatus).toBe('INTEGRATED');

      const subGen = new SubtitleGenerator();
      await writeFile(
        join(pocDir, 'alignment-quality-report.json'),
        JSON.stringify(qualityReport, null, 2),
        'utf-8',
      );
      await writeFile(
        join(pocDir, 'corrected-subtitles.ass'),
        subGen.toAss(qualityReport.correctedAlignment),
        'utf-8',
      );
      await writeFile(
        join(pocDir, 'corrected-subtitles.srt'),
        subGen.toSrt(qualityReport.correctedAlignment),
        'utf-8',
      );

      const previewFrame = join(pocDir, 'preview-frame-1.png');
      await new Promise<void>((resolve, reject) => {
        const proc = spawn(
          'ffmpeg',
          ['-y', '-ss', '3.2', '-i', muxRes.outputPath, '-frames:v', '1', previewFrame],
          { stdio: 'ignore' },
        );
        proc.on('error', reject);
        proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}`))));
      });
      expect(existsSync(previewFrame)).toBe(true);
      expect(statSync(previewFrame).size).toBeGreaterThan(1000);
    } finally {
      sqlite.close();
    }
  }, 120000);
});
