import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { AppDatabase, SqliteClient } from '../db/client.js';
import { jobEventLogs, reelJobs } from '../db/schema.js';
import { SpeechAlignmentResult, SpeechAlignmentResultSchema } from '../domain/audio-schemas.js';
import { HookTitle, HookTitleStyle } from '../domain/hook-title-schemas.js';
import { MusicAssetMetadata, MusicMood } from '../domain/music-schemas.js';
import {
  assertProductionReadiness,
  ExecutionMode,
  PIPELINE_STAGE_ORDER,
  PipelineStage,
  ProviderReadinessDescriptor,
} from '../domain/pipeline-stages.js';
import {
  computeSpeechDrivenSceneTimings,
  deriveMoodFromScript,
  deriveVoiceProfileForStyle,
  DynamicVoiceProfile,
  resolveEditorialStyle,
} from '../domain/production-context.js';
import { ScriptContent, TopicInput, TopicInputSchema } from '../domain/script-schemas.js';
import { Storyboard } from '../domain/storyboard-schemas.js';
import { AlignmentQualityReport, AlignmentQualityValidator } from '../engine/alignment-quality-validator.js';
import { CoverGenerator, CoverMetadata } from '../engine/cover-generator.js';
import { SceneQualityValidator } from '../engine/scene-quality-validator.js';
import { Timeline } from '../engine/timeline-builder.js';
import {
  ImageGenerationProvider,
  LlmProvider,
  SpeechAlignmentProvider,
  TtsProvider,
} from '../ports/providers.js';
import { FinalRenderResult, FinalRenderService } from './final-render-service.js';
import { HookTitleService } from './hook-title-service.js';
import { HumanReviewService } from './human-review-service.js';
import { ImageGenerationService } from './image-generation-service.js';
import { NarrationService } from './narration-service.js';
import { RigAnimationService } from './rig-animation-service.js';
import { AssembleVideoResult, SceneAssemblyService } from './scene-assembly-service.js';
import { ScriptService } from './script-service.js';
import { StoryboardService } from './storyboard-service.js';

export interface PipelineProviders {
  llm: LlmProvider;
  imageGen: ImageGenerationProvider;
  tts: TtsProvider;
  speechAlignment: SpeechAlignmentProvider;
  readiness: ProviderReadinessDescriptor[];
}

export interface RunPipelineInput {
  jobId: string;
  workerId: string;
  leaseGeneration: number;
  topicInput: TopicInput;
  mood: MusicMood;
  mode: ExecutionMode;
  outputDir: string;
  availableMusicTracks: MusicAssetMetadata[];
  preferredHookStyle?: HookTitleStyle;
  hookTitleOverride?: string;
  voiceId?: string;
  stopAfterStage?: PipelineStage;
}

export interface PipelineCheckpoint {
  jobId: string;
  completedStages: PipelineStage[];
  stageDurationsMs: Partial<Record<PipelineStage, number>>;
  topicSnapshot?: TopicInput;
  sourceVideoMode?: 'REWRITE_ORIGINAL' | 'KEEP_TRANSCRIPT';
  scriptVersionId?: string;
  scriptContent?: ScriptContent;
  coverHookTitle?: HookTitle;
  hookTitle?: HookTitle;
  storyboard?: Storyboard;
  sceneImages?: Array<{ sceneIndex: number; filePath: string }>;
  narrationAudioAssetId?: string;
  narrationPath?: string;
  narrationDurationS?: number;
  voiceProfile?: DynamicVoiceProfile;
  resolvedMood?: MusicMood;
  rawAlignment?: SpeechAlignmentResult;
  alignmentReport?: AlignmentQualityReport;
  assemblyResult?: AssembleVideoResult;
  finalRenderResult?: FinalRenderResult;
  coverMetadata?: CoverMetadata;
  reviewId?: string;
}

export interface RunPipelineResult {
  jobId: string;
  status: 'PENDING_REVIEW' | 'STOPPED_AT_CHECKPOINT';
  lastCompletedStage: PipelineStage;
  checkpoint: PipelineCheckpoint;
  publishEligible: boolean;
}

export class ProductionPipelineService {
  private readonly scriptSvc: ScriptService;
  private readonly hookTitleSvc = new HookTitleService();
  private readonly storyboardSvc: StoryboardService;
  private readonly imageGenSvc: ImageGenerationService;
  private readonly rigAnimSvc: RigAnimationService;
  private readonly narrationSvc: NarrationService;
  private readonly alignValidator = new AlignmentQualityValidator(0.7);
  private readonly sceneQualityValidator = new SceneQualityValidator();
  private readonly sceneAssemblySvc: SceneAssemblyService;
  private readonly finalRenderSvc: FinalRenderService;
  private readonly coverGen = new CoverGenerator();
  private readonly reviewSvc: HumanReviewService;

  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
    private readonly providers: PipelineProviders,
  ) {
    this.scriptSvc = new ScriptService(db, sqlite, providers.llm);
    this.storyboardSvc = new StoryboardService(db, sqlite, providers.llm);
    this.imageGenSvc = new ImageGenerationService(db, sqlite, providers.imageGen);
    this.rigAnimSvc = new RigAnimationService(db, sqlite);
    this.narrationSvc = new NarrationService(db, sqlite, providers.tts);
    this.sceneAssemblySvc = new SceneAssemblyService(db, sqlite);
    this.finalRenderSvc = new FinalRenderService(db, sqlite);
    this.reviewSvc = new HumanReviewService(db, sqlite);
  }

  private assertLeaseAndNotCancelled(jobId: string, workerId: string, leaseGeneration: number): void {
    const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get();
    if (!job) {
      throw new Error(`ProductionPipelineService: Job not found: ${jobId}`);
    }
    if (job.status === 'CANCELLED') {
      throw new Error(`JobCancelledError: Job ${jobId} was cancelled`);
    }
    if (
      job.status !== 'RUNNING' ||
      job.lockedBy !== workerId ||
      job.leaseGeneration !== leaseGeneration
    ) {
      throw new Error(
        `StaleWorkerFencingError: Worker ${workerId} (lease=${leaseGeneration}) lost lease for job ${jobId} (current: ${job.lockedBy}, lease=${job.leaseGeneration}, status=${job.status})`,
      );
    }
  }

  private updateStage(jobId: string, stage: PipelineStage, durationMs?: number): void {
    const now = new Date().toISOString();
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .update(reelJobs)
        .set({ currentStage: stage, heartbeatAt: now, updatedAt: now })
        .where(eq(reelJobs.id, jobId))
        .run();

      this.db
        .insert(jobEventLogs)
        .values({
          id: `evt-pipe-${randomUUID()}`,
          jobId,
          sceneIndex: null,
          stage,
          level: 'INFO',
          message: durationMs !== undefined ? `Stage ${stage} completed in ${durationMs}ms` : `Stage ${stage} entered`,
          createdAt: now,
        })
        .run();

      this.sqlite.exec('COMMIT');
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  private loadOrInitCheckpoint(checkpointPath: string, jobId: string): PipelineCheckpoint {
    if (existsSync(checkpointPath)) {
      return JSON.parse(readFileSync(checkpointPath, 'utf-8')) as PipelineCheckpoint;
    }
    return {
      jobId,
      completedStages: [],
      stageDurationsMs: {},
    };
  }

  private saveCheckpoint(checkpointPath: string, cp: PipelineCheckpoint): void {
    writeFileSync(checkpointPath, JSON.stringify(cp, null, 2), 'utf-8');
  }

  async runJob(input: RunPipelineInput): Promise<RunPipelineResult> {
    assertProductionReadiness(input.mode, this.providers.readiness, input.availableMusicTracks);
    if (input.mode === 'PRODUCTION') {
      const actualProviders = [
        this.providers.llm.name,
        this.providers.imageGen.name,
        this.providers.tts.name,
        this.providers.speechAlignment.name,
      ];
      const mockFound = actualProviders.filter((n) => /^mock[-_]/i.test(n));
      if (mockFound.length > 0) {
        throw new Error(
          `ProductionReadinessError: Mock provider instances are forbidden in PRODUCTION mode: ${mockFound.join(', ')}`,
        );
      }
    }

    mkdirSync(input.outputDir, { recursive: true });
    const checkpointPath = join(input.outputDir, 'pipeline-checkpoint.json');
    const cp = this.loadOrInitCheckpoint(checkpointPath, input.jobId);

    const jobRow = this.db.select().from(reelJobs).where(eq(reelJobs.id, input.jobId)).get();
    if (!jobRow) {
      throw new Error(`ProductionPipelineService: Job not found: ${input.jobId}`);
    }
    const validatedTopicInput = TopicInputSchema.parse(input.topicInput);
    if (jobRow.topic.trim() !== validatedTopicInput.topic.trim()) {
      throw new Error(
        `TopicMismatchError: Job ${input.jobId} is bound to immutable topic "${jobRow.topic}" and cannot be run with "${validatedTopicInput.topic}"`,
      );
    }
    if (!cp.topicSnapshot) {
      cp.topicSnapshot = validatedTopicInput;
    } else if (cp.topicSnapshot.topic.trim() !== validatedTopicInput.topic.trim()) {
      throw new Error(
        `TopicMismatchError: Checkpoint for job ${input.jobId} is bound to "${cp.topicSnapshot.topic}"`,
      );
    }

    const runStage = async (stage: PipelineStage, fn: () => Promise<void>): Promise<boolean> => {
      this.assertLeaseAndNotCancelled(input.jobId, input.workerId, input.leaseGeneration);
      if (!cp.completedStages.includes(stage)) {
        const t0 = Date.now();
        await fn();
        const elapsed = Date.now() - t0;
        cp.completedStages.push(stage);
        cp.stageDurationsMs[stage] = elapsed;
        this.updateStage(input.jobId, stage, elapsed);
        this.saveCheckpoint(checkpointPath, cp);
      }
      return input.stopAfterStage === stage;
    };

    const stopAt = (stage: PipelineStage): RunPipelineResult => ({
      jobId: input.jobId,
      status: 'STOPPED_AT_CHECKPOINT',
      lastCompletedStage: stage,
      checkpoint: cp,
      publishEligible: false,
    });

    if (
      await runStage('TOPIC_INPUT', async () => {
        TopicInputSchema.parse(input.topicInput);
      })
    ) {
      return stopAt('TOPIC_INPUT');
    }

    if (
      await runStage('SCRIPT_GENERATION', async () => {
        // Never overwrite verbatim/human-edited scripts (e.g. KEEP_TRANSCRIPT mode) on retry/restart
        const versions = this.scriptSvc.getScriptVersions(input.jobId);
        const preserved = [...versions]
          .reverse()
          .find((v) => v.providerName === 'whisper-verbatim' || v.providerName === 'human-editor');
        if (preserved?.contentJson && (cp.sourceVideoMode === 'KEEP_TRANSCRIPT' || preserved.providerName === 'whisper-verbatim')) {
          cp.scriptVersionId = preserved.id;
          cp.scriptContent = JSON.parse(preserved.contentJson) as ScriptContent;
          return;
        }
        if (cp.sourceVideoMode === 'KEEP_TRANSCRIPT' && cp.scriptVersionId && cp.scriptContent) {
          return;
        }
        const gen = await this.scriptSvc.generateScript(input.jobId, cp.topicSnapshot ?? validatedTopicInput);
        cp.scriptVersionId = gen.scriptVersion.id;
        cp.scriptContent = gen.content;
      })
    ) {
      return stopAt('SCRIPT_GENERATION');
    }

    if (
      await runStage('SCRIPT_QUALITY_VALIDATION', async () => {
        if (!cp.scriptVersionId) throw new Error('Missing scriptVersionId');
        const approved = this.scriptSvc.approveScriptVersion(cp.scriptVersionId);
        if (!approved.isApproved) {
          throw new Error(`ScriptQualityGate: Script ${cp.scriptVersionId} was not approved`);
        }
      })
    ) {
      return stopAt('SCRIPT_QUALITY_VALIDATION');
    }

    if (
      await runStage('HOOK_TITLE_GENERATION', async () => {
        if (!cp.scriptVersionId || !cp.scriptContent) throw new Error('Missing script');
        const hooks = await this.hookTitleSvc.generateCoverAndVideoHooksWithLlm(
          {
            scriptVersionId: cp.scriptVersionId,
            script: cp.scriptContent,
            preferredStyle: input.preferredHookStyle ?? 'CURIOSITY',
          },
          this.providers.llm,
        );
        cp.coverHookTitle = hooks.coverHookTitle;
        if (input.hookTitleOverride?.trim()) {
          const overrideText = input.hookTitleOverride.trim();
          cp.hookTitle = {
            ...hooks.inVideoHookTitle,
            text: overrideText,
            lineCount: overrideText.length > 19 ? 2 : 1,
            position: { x: 540, y: 450 },
          };
        } else {
          cp.hookTitle = hooks.inVideoHookTitle;
        }
      })
    ) {
      return stopAt('HOOK_TITLE_GENERATION');
    }

    if (
      await runStage('STORYBOARD_GENERATION', async () => {
        if (!cp.scriptVersionId) throw new Error('Missing scriptVersionId');
        const sbRes = await this.storyboardSvc.generateStoryboard(input.jobId, cp.scriptVersionId);
        if (sbRes.quality.status === 'VALIDATION_ERROR') {
          throw new Error(`StoryboardQualityGate: ${sbRes.quality.issues.map((i) => i.message).join('; ')}`);
        }
        cp.storyboard = sbRes.storyboard;
      })
    ) {
      return stopAt('STORYBOARD_GENERATION');
    }

    if (
      await runStage('VISUAL_ASSET_GENERATION', async () => {
        if (!cp.scriptVersionId || !cp.storyboard) throw new Error('Missing storyboard');
        const imgs = await this.imageGenSvc.generateSceneImages(
          input.jobId,
          cp.scriptVersionId,
          cp.storyboard,
        );
        cp.sceneImages = imgs.map((im) => ({ sceneIndex: im.sceneIndex, filePath: im.filePath }));
      })
    ) {
      return stopAt('VISUAL_ASSET_GENERATION');
    }

    if (
      await runStage('CHARACTER_ANIMATION', async () => {
        if (!cp.scriptVersionId || !cp.storyboard) throw new Error('Missing storyboard');
        const rigDir = join(input.outputDir, 'rig-clips');
        await this.rigAnimSvc.animateStoryboard(input.jobId, cp.scriptVersionId, cp.storyboard, rigDir);
      })
    ) {
      return stopAt('CHARACTER_ANIMATION');
    }

    if (
      await runStage('NARRATION_GENERATION', async () => {
        if (!cp.scriptVersionId || !cp.scriptContent) throw new Error('Missing scriptVersionId');
        const style = resolveEditorialStyle(cp.scriptContent);
        const voiceProfile = deriveVoiceProfileForStyle(style, input.voiceId);
        cp.voiceProfile = voiceProfile;
        cp.resolvedMood = deriveMoodFromScript(cp.scriptContent, input.mood);
        const narRes = await this.narrationSvc.generateNarration(input.jobId, cp.scriptVersionId, {
          outputDir: join(input.outputDir, 'audio'),
          voiceId: voiceProfile.voiceId,
          rate: voiceProfile.rate,
        });
        cp.narrationAudioAssetId = narRes.audioAsset.id;
        cp.narrationPath = narRes.audioAsset.filePath;
        cp.narrationDurationS = narRes.validation.durationSeconds;
      })
    ) {
      return stopAt('NARRATION_GENERATION');
    }

    if (
      await runStage('SPEECH_ALIGNMENT', async () => {
        if (!cp.narrationPath || !cp.scriptContent || !cp.narrationAudioAssetId || !cp.scriptVersionId) {
          throw new Error('Missing narration audio');
        }
        const expectedText = cp.scriptContent.segments.map((s) => s.text).join(' ');
        type AlignedSeg = {
          segmentIndex: number;
          text: string;
          startTime: number;
          endTime: number;
          words?: Array<{ word: string; startTime: number; endTime: number; confidence?: number }>;
        };
        let alignedSegments: AlignedSeg[];
        let hasWordTimestamps = false;
        try {
          const aligned = await this.providers.speechAlignment.align({
            audioPath: cp.narrationPath,
            expectedText,
          });
          alignedSegments = aligned.map((seg, i) => {
            const words = seg.words
              ?.filter((w) => w.word.trim().length > 0 && w.endMs > w.startMs)
              .map((w) => ({
                word: w.word.trim(),
                startTime: w.startMs / 1000,
                endTime: w.endMs / 1000,
                ...(w.confidence !== undefined ? { confidence: w.confidence } : {}),
              }));
            if (words && words.length > 0) hasWordTimestamps = true;
            return {
              segmentIndex: i,
              text: seg.text,
              startTime: seg.startMs / 1000,
              endTime: seg.endMs / 1000,
              ...(words && words.length > 0 ? { words } : {}),
            };
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!/0 speech segments|no speech/i.test(msg)) {
            throw err;
          }
          const totalDur = cp.narrationDurationS && cp.narrationDurationS > 0 ? cp.narrationDurationS : 24;
          const segs = cp.scriptContent.segments;
          const segWordCounts = segs.map((s) => Math.max(1, s.text.split(/\s+/).filter(Boolean).length));
          const sumWords = segWordCounts.reduce((a, b) => a + b, 0);
          let cursor = 0;
          alignedSegments = segs.map((s, idx) => {
            const dur = totalDur * (segWordCounts[idx]! / sumWords);
            const startTime = Number(cursor.toFixed(3));
            cursor += dur;
            const endTime = Number((idx === segs.length - 1 ? totalDur : cursor).toFixed(3));
            return {
              segmentIndex: idx,
              text: s.text,
              startTime,
              endTime: Math.max(startTime + 0.2, endTime),
            };
          });
        }
        cp.rawAlignment = SpeechAlignmentResultSchema.parse({
          audioAssetId: cp.narrationAudioAssetId,
          scriptVersionId: cp.scriptVersionId,
          alignmentProvider: this.providers.speechAlignment.name,
          modelVersion: 'v1',
          alignmentLevel: hasWordTimestamps ? 'WORD_LEVEL' : 'SEGMENT_LEVEL',
          segments: alignedSegments,
        });
      })
    ) {
      return stopAt('SPEECH_ALIGNMENT');
    }

    if (
      await runStage('ALIGNMENT_QUALITY_VALIDATION', async () => {
        if (!cp.rawAlignment || !cp.scriptContent || !cp.narrationDurationS) {
          throw new Error('Missing alignment or script');
        }
        const expectedText = cp.scriptContent.segments.map((s) => s.text).join(' ');
        const report = this.alignValidator.analyzeAndCorrect(
          cp.rawAlignment,
          expectedText,
          cp.narrationDurationS,
        );
        if (!report.timestampValid) {
          throw new Error(
            `AlignmentQualityGate: ${report.timestampIssues.map((i) => i.message).join('; ')}`,
          );
        }
        // If Whisper dropped a large portion of the narration (e.g. >35% missing words
        // or aligned span covers <60% of narrationDurationS), fall back to proportional
        // segment timing from the approved scriptContent so subtitles are never missing.
        const totalWords = expectedText.split(/\s+/).filter(Boolean).length;
        const missingRatio = totalWords > 0 ? report.missingFromAsr.length / totalWords : 0;
        const alignedSpanS = report.correctedAlignment.segments.reduce(
          (acc, s) => acc + Math.max(0, s.endTime - s.startTime),
          0,
        );
        const spanRatio = cp.narrationDurationS > 0 ? alignedSpanS / cp.narrationDurationS : 1;
        if (missingRatio > 0.35 || spanRatio < 0.6) {
          const segs = cp.scriptContent.segments;
          const segWordCounts = segs.map((s) => Math.max(1, s.text.split(/\s+/).filter(Boolean).length));
          const sumWords = segWordCounts.reduce((a, b) => a + b, 0);
          let cursor = 0;
          const fallbackSegments = segs.map((s, idx) => {
            const frac = segWordCounts[idx]! / sumWords;
            const dur = cp.narrationDurationS! * frac;
            const startTime = Number(cursor.toFixed(3));
            cursor += dur;
            const endTime = Number((idx === segs.length - 1 ? cp.narrationDurationS! : cursor).toFixed(3));
            return {
              segmentIndex: idx,
              text: s.text,
              startTime,
              endTime: Math.max(startTime + 0.2, endTime),
            };
          });
          report.correctedAlignment = {
            ...report.correctedAlignment,
            segments: fallbackSegments,
          };
        }
        cp.alignmentReport = report;
      })
    ) {
      return stopAt('ALIGNMENT_QUALITY_VALIDATION');
    }

    if (
      await runStage('SUBTITLE_GENERATION', async () => {
        if (!cp.alignmentReport) throw new Error('Missing alignmentReport');
      })
    ) {
      return stopAt('SUBTITLE_GENERATION');
    }

    if (
      await runStage('SCENE_ASSEMBLY', async () => {
        if (!cp.scriptVersionId || !cp.storyboard) throw new Error('Missing storyboard');
        const sceneOverrides =
          cp.alignmentReport?.correctedAlignment && cp.narrationDurationS
            ? computeSpeechDrivenSceneTimings(
                cp.storyboard,
                cp.alignmentReport.correctedAlignment,
                cp.narrationDurationS,
              ).map((t) => ({ sceneIndex: t.sceneIndex, durationS: t.durationS }))
            : undefined;
        const asm = await this.sceneAssemblySvc.assemble({
          jobId: input.jobId,
          scriptVersionId: cp.scriptVersionId,
          storyboardVersionId: 'sb-v1',
          storyboard: cp.storyboard,
          outputDir: join(input.outputDir, 'assembly'),
          workerId: input.workerId,
          leaseGeneration: input.leaseGeneration,
          preferSceneImages: true,
          sceneOverrides,
        });
        const sq = this.sceneQualityValidator.validate(cp.storyboard, asm.timeline);
        if (!sq.valid) {
          throw new Error(`SceneQualityGate: ${sq.issues.map((i) => i.message).join('; ')}`);
        }
        cp.assemblyResult = asm;
      })
    ) {
      return stopAt('SCENE_ASSEMBLY');
    }

    if (
      await runStage('AUDIO_MIXING', async () => {
        if (!cp.assemblyResult || !cp.narrationPath) throw new Error('Missing assembly or narration');
      })
    ) {
      return stopAt('AUDIO_MIXING');
    }

    if (
      await runStage('FINAL_RENDER', async () => {
        if (
          !cp.scriptVersionId ||
          !cp.scriptContent ||
          !cp.assemblyResult ||
          !cp.narrationPath ||
          !cp.narrationDurationS ||
          !cp.alignmentReport ||
          !cp.hookTitle
        ) {
          throw new Error('Missing inputs for FINAL_RENDER');
        }
        const finalRes = await this.finalRenderSvc.renderFinal({
          jobId: input.jobId,
          scriptVersionId: cp.scriptVersionId,
          storyboardVersionId: 'sb-v1',
          script: cp.scriptContent,
          mood: cp.resolvedMood ?? deriveMoodFromScript(cp.scriptContent, input.mood),
          sourceVideoPath: cp.assemblyResult.outputPath,
          timeline: cp.assemblyResult.timeline as Timeline,
          narrationPath: cp.narrationPath,
          narrationDurationS: cp.narrationDurationS,
          alignment: cp.alignmentReport.correctedAlignment,
          availableMusicTracks: input.availableMusicTracks,
          outputDir: join(input.outputDir, 'final'),
          hookTitle: cp.hookTitle,
          persistentHookTitle: true,
          enableDucking: true,
          workerId: input.workerId,
          leaseGeneration: input.leaseGeneration,
        });
        cp.finalRenderResult = finalRes;
      })
    ) {
      return stopAt('FINAL_RENDER');
    }

    if (
      await runStage('FINAL_QC', async () => {
        if (!cp.finalRenderResult) throw new Error('Missing finalRenderResult');
        if (cp.finalRenderResult.qcReport.status === 'VALIDATION_ERROR') {
          throw new Error(
            `FinalQcGate: ${cp.finalRenderResult.qcReport.issues.map((i) => i.message).join('; ')}`,
          );
        }
      })
    ) {
      return stopAt('FINAL_QC');
    }

    if (
      await runStage('COVER_GENERATION', async () => {
        const coverHook = cp.coverHookTitle ?? cp.hookTitle;
        if (!cp.finalRenderResult || !coverHook || !cp.sceneImages?.length) {
          throw new Error('Missing inputs for COVER_GENERATION');
        }
        cp.coverMetadata = await this.coverGen.generate({
          videoVersionId: cp.finalRenderResult.videoVersionId,
          hookTitle: coverHook,
          sceneImagePath: cp.sceneImages[0]!.filePath,
          outputDir: join(input.outputDir, 'cover'),
          brandLabel: 'Vạn Góc Nhìn',
        });
      })
    ) {
      return stopAt('COVER_GENERATION');
    }

    if (
      await runStage('PENDING_REVIEW', async () => {
        if (!cp.finalRenderResult) throw new Error('Missing finalRenderResult');
        const rev = this.reviewSvc.createPendingReview(
          cp.finalRenderResult.videoVersionId,
          input.jobId,
          cp.finalRenderResult.qcReportId,
        );
        cp.reviewId = rev.id;
        this.db
          .update(reelJobs)
          .set({
            status: 'PENDING_APPROVAL',
            currentStage: 'PENDING_REVIEW',
            finalVideoPath: cp.finalRenderResult.outputPath,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(reelJobs.id, input.jobId))
          .run();
      })
    ) {
      return {
        jobId: input.jobId,
        status: 'PENDING_REVIEW',
        lastCompletedStage: 'PENDING_REVIEW',
        checkpoint: cp,
        publishEligible: this.reviewSvc.isPublishEligible(cp.finalRenderResult!.videoVersionId).eligible,
      };
    }

    const lastStage =
      cp.completedStages[cp.completedStages.length - 1] ?? PIPELINE_STAGE_ORDER[0]!;
    return {
      jobId: input.jobId,
      status: 'PENDING_REVIEW',
      lastCompletedStage: lastStage,
      checkpoint: cp,
      publishEligible: cp.finalRenderResult
        ? this.reviewSvc.isPublishEligible(cp.finalRenderResult.videoVersionId).eligible
        : false,
    };
  }
}
