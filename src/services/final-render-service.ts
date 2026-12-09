import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import { AppDatabase, SqliteClient } from '../db/client.js';
import { audioAssets, jobEventLogs, qcReports, reelJobs, scriptVersions, videoVersions } from '../db/schema.js';
import { SpeechAlignmentResult, SpeechAlignmentResultSchema } from '../domain/audio-schemas.js';
import { HookTitle, HookTitleSchema } from '../domain/hook-title-schemas.js';
import { CoverMetadata } from '../engine/cover-generator.js';
import { MusicAssetMetadata, MusicMood } from '../domain/music-schemas.js';
import { ScriptContent, ScriptContentSchema } from '../domain/script-schemas.js';
import { AudioMixingEngine } from '../engine/audio-mixing-engine.js';
import { FinalQcReport, FinalVideoQualityValidator } from '../engine/final-video-quality-validator.js';
import { NarrationSync } from '../engine/narration-sync.js';
import { SubtitleGenerator, SubtitleOptions } from '../engine/subtitle-generator.js';
import { Timeline, TimelineSchema } from '../engine/timeline-builder.js';
import { MusicSelectionDecision, MusicSelectionService } from './music-selection-service.js';

export interface FinalRenderInput {
  jobId: string;
  scriptVersionId: string;
  storyboardVersionId: string;
  script: ScriptContent;
  mood: MusicMood;
  sourceVideoPath: string;
  timeline: Timeline;
  narrationPath: string;
  narrationDurationS: number;
  alignment: SpeechAlignmentResult;
  availableMusicTracks: MusicAssetMetadata[];
  outputDir: string;
  hookTitle: HookTitle;
  coverHookTitle?: HookTitle;
  persistentHookTitle?: boolean;
  coverMetadata?: CoverMetadata;
  subtitleOptions?: SubtitleOptions;
  musicVolumeDb?: number;
  enableDucking?: boolean;
  forceRegenerate?: boolean;
  workerId?: string;
  leaseGeneration?: number;
}

export interface FinalRenderResult {
  videoVersionId: string;
  qcReportId: string;
  assemblyVersion: number;
  outputPath: string;
  assPath: string;
  srtPath: string;
  checksumSha256: string;
  inputHash: string;
  deduplicated: boolean;
  musicDecision: MusicSelectionDecision;
  qcReport: FinalQcReport;
}

const FINAL_RENDER_VERSION = 'FINAL_RENDER_V1';

function escapeFfmpegFilterPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', (e) => reject(new Error(`ffmpeg final render spawn failed: ${e.message}`)));
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg final render exited ${code}: ${stderr.slice(-600)}`));
    });
  });
}

export class FinalRenderService {
  private readonly musicSelector = new MusicSelectionService();
  private readonly mixer = new AudioMixingEngine();
  private readonly subtitleGen = new SubtitleGenerator();
  private readonly narrationSync = new NarrationSync();
  private readonly qcValidator = new FinalVideoQualityValidator();

  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
  ) {}

  async renderFinal(input: FinalRenderInput): Promise<FinalRenderResult> {
    const assertWorkerFence = (): void => {
      if (input.workerId === undefined && input.leaseGeneration === undefined) return;
      const currentJob = this.db.select().from(reelJobs).where(eq(reelJobs.id, input.jobId)).get();
      if (
        !currentJob ||
        currentJob.status !== 'RUNNING' ||
        currentJob.lockedBy !== input.workerId ||
        currentJob.leaseGeneration !== input.leaseGeneration
      ) {
        throw new Error(
          `StaleWorkerFencingError: Worker ${input.workerId ?? 'unknown'} (lease=${input.leaseGeneration ?? 'none'}) lost lease for ${input.jobId}`,
        );
      }
    };

    const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, input.jobId)).get();
    if (!job) throw new Error(`FinalRenderService: Job not found: ${input.jobId}`);
    assertWorkerFence();

    const sv = this.db
      .select()
      .from(scriptVersions)
      .where(and(eq(scriptVersions.id, input.scriptVersionId), eq(scriptVersions.jobId, input.jobId)))
      .get();
    if (!sv || !sv.isApproved) {
      throw new Error(`FinalRenderService: ScriptVersion ${input.scriptVersionId} not found or not APPROVED`);
    }

    if (!existsSync(input.sourceVideoPath)) {
      throw new Error(`FinalRenderService: Source video not found: ${input.sourceVideoPath}`);
    }

    const script = ScriptContentSchema.parse(input.script);
    const timeline = TimelineSchema.parse(input.timeline);
    const rawAlignment = SpeechAlignmentResultSchema.parse(input.alignment);
    const hookTitle = HookTitleSchema.parse(input.hookTitle);
    const persistentHook = input.persistentHookTitle === true;
    const narrationDelayS = persistentHook ? 0 : hookTitle.displayDuration;

    // Shift alignment timestamps by narrationDelayS so narration & subtitles start cleanly
    // after the opening Hook Title finishes (no overlap, no truncation).
    const shiftedAlignment: SpeechAlignmentResult = SpeechAlignmentResultSchema.parse({
      ...rawAlignment,
      segments: rawAlignment.segments.map((seg) => ({
        ...seg,
        startTime: Number((seg.startTime + narrationDelayS).toFixed(3)),
        endTime: Number((seg.endTime + narrationDelayS).toFixed(3)),
        words: seg.words?.map((w) => ({
          ...w,
          startTime: Number((w.startTime + narrationDelayS).toFixed(3)),
          endTime: Number((w.endTime + narrationDelayS).toFixed(3)),
        })),
      })),
    });
    const shiftedAudioDurationS = Number((input.narrationDurationS + narrationDelayS).toFixed(3));

    if (input.coverMetadata) {
      const expectedCoverText = input.coverHookTitle?.text;
      if (
        input.coverMetadata.sourceScriptVersionId !== input.scriptVersionId ||
        (expectedCoverText !== undefined && input.coverMetadata.hookTitleText !== expectedCoverText)
      ) {
        throw new Error(
          `CoverHookMismatchError: Cover metadata ("${input.coverMetadata.hookTitleText}", ${input.coverMetadata.sourceScriptVersionId}) does not match expected script/cover hook (${input.scriptVersionId})`,
        );
      }
    }

    const syncPlan = this.narrationSync.plan(timeline, shiftedAlignment, shiftedAudioDurationS, 'EXTEND_VIDEO');
    const defaultVolumeByMood: Record<MusicMood, number> = {
      CALM: -22,
      EMOTIONAL: -22,
      REFLECTIVE: -24,
      INSPIRATIONAL: -23,
      POSITIVE: -23,
      TENSE: -25,
    };
    const musicDecision = this.musicSelector.select({
      script,
      mood: input.mood,
      videoDurationS: syncPlan.targetVideoDurationS,
      availableTracks: input.availableMusicTracks,
      targetMusicVolumeDb: input.musicVolumeDb ?? defaultVolumeByMood[input.mood] ?? -24,
    });

    const sourceSha = createHash('sha256').update(await readFile(input.sourceVideoPath)).digest('hex');
    const narSha = createHash('sha256').update(await readFile(input.narrationPath)).digest('hex');

    const enableDucking = input.enableDucking ?? true;
    const inputHash = createHash('sha256')
      .update(
        JSON.stringify({
          sourceSha,
          narSha,
          alignment: shiftedAlignment,
          musicTrackSha: musicDecision.selectedTrack?.sha256 ?? null,
          musicDecision,
          enableDucking,
          hookTitle,
          subtitleOptions: input.subtitleOptions ?? {},
          version: FINAL_RENDER_VERSION,
        }),
      )
      .digest('hex');

    if (!input.forceRegenerate) {
      const existing = this.db
        .select()
        .from(videoVersions)
        .where(and(eq(videoVersions.jobId, input.jobId), eq(videoVersions.inputHash, inputHash)))
        .orderBy(desc(videoVersions.assemblyVersion))
        .get();

      if (existing && existsSync(existing.outputPath)) {
        const assPath = existing.outputPath.replace(/\.mp4$/i, '.ass');
        const srtPath = existing.outputPath.replace(/\.mp4$/i, '.srt');
        const qc = await this.qcValidator.validate(existing.outputPath, {
          expectedDurationS: syncPlan.targetVideoDurationS,
          expectAudio: true,
          assPath: existsSync(assPath) ? assPath : undefined,
          expectHookTitle: true,
          expectSubtitles: true,
          expectedChecksumSha256: existing.checksumSha256,
        });
        if (qc.status !== 'VALIDATION_ERROR') {
          const existingQc = this.db
            .select()
            .from(qcReports)
            .where(eq(qcReports.videoId, existing.id))
            .orderBy(desc(qcReports.createdAt))
            .get();
          return {
            videoVersionId: existing.id,
            qcReportId: existingQc?.id ?? `qc-${existing.id}`,
            assemblyVersion: existing.assemblyVersion,
            outputPath: existing.outputPath,
            assPath,
            srtPath,
            checksumSha256: existing.checksumSha256,
            inputHash,
            deduplicated: true,
            musicDecision,
            qcReport: qc,
          };
        }
      }
    }

    const latest = this.db
      .select()
      .from(videoVersions)
      .where(eq(videoVersions.jobId, input.jobId))
      .orderBy(desc(videoVersions.assemblyVersion))
      .get();
    const assemblyVersion = (latest?.assemblyVersion ?? 0) + 1;

    await mkdir(input.outputDir, { recursive: true });
    const tempDir = join(input.outputDir, `.tmp-final-${input.jobId}-v${assemblyVersion}-${Date.now()}`);
    await mkdir(tempDir, { recursive: true });

    const assPath = join(input.outputDir, `${input.jobId}-v${assemblyVersion}.ass`);
    const srtPath = join(input.outputDir, `${input.jobId}-v${assemblyVersion}.srt`);
    const outputPath = join(input.outputDir, `${input.jobId}-v${assemblyVersion}.mp4`);
    const mixedAudioPath = join(tempDir, 'mixed.m4a');

    try {
      const mixResult = await this.mixer.mix({
        narrationPath: input.narrationPath,
        musicPath: musicDecision.selectedTrack?.filePath ?? null,
        outputPath: mixedAudioPath,
        targetDurationS: syncPlan.targetVideoDurationS,
        narrationVolumeDb: 0,
        narrationDelayS,
        musicVolumeDb: musicDecision.targetVolumeDb,
        fadeInS: musicDecision.fadeInS,
        fadeOutS: musicDecision.fadeOutS,
        enableDucking,
      });

      const mergedSubOpts: SubtitleOptions = {
        ...input.subtitleOptions,
        hookTitle,
        persistentHookTitle: persistentHook,
        totalDurationS: syncPlan.targetVideoDurationS,
      };
      await writeFile(assPath, this.subtitleGen.toAss(shiftedAlignment, mergedSubOpts), 'utf-8');
      await writeFile(srtPath, this.subtitleGen.toSrt(shiftedAlignment, mergedSubOpts), 'utf-8');

      const vFilters: string[] = [];
      if (narrationDelayS > 0) {
        const startPad = Math.min(narrationDelayS, syncPlan.videoExtendS);
        const endPad = Math.max(0, Number((syncPlan.videoExtendS - startPad).toFixed(3)));
        if (startPad > 0 && endPad > 0) {
          vFilters.push(`tpad=start_duration=${startPad}:start_mode=clone:stop_duration=${endPad}:stop_mode=clone`);
        } else if (startPad > 0) {
          vFilters.push(`tpad=start_duration=${startPad}:start_mode=clone`);
        } else if (endPad > 0) {
          vFilters.push(`tpad=stop_duration=${endPad}:stop_mode=clone`);
        }
      } else if (syncPlan.videoExtendS > 0) {
        vFilters.push(`tpad=stop_mode=clone:stop_duration=${syncPlan.videoExtendS}`);
      }
      vFilters.push(`ass='${escapeFfmpegFilterPath(assPath)}'`);
      vFilters.push('scale=in_range=full:out_range=tv', 'format=yuv420p');

      await runFfmpeg([
        '-y',
        '-i',
        input.sourceVideoPath,
        '-i',
        mixResult.outputPath,
        '-vf',
        vFilters.join(','),
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-color_range',
        'tv',
        '-r',
        '30',
        '-c:a',
        'copy',
        '-t',
        String(syncPlan.targetVideoDurationS),
        '-movflags',
        '+faststart',
        outputPath,
      ]);

      const qcReport = await this.qcValidator.validate(outputPath, {
        expectedDurationS: syncPlan.targetVideoDurationS,
        expectAudio: true,
        assPath,
        expectHookTitle: true,
        expectSubtitles: true,
      });

      if (qcReport.status === 'VALIDATION_ERROR') {
        throw new Error(
          `FinalRenderService: Final QC failed: ${qcReport.issues.map((i) => i.message).join('; ')}`,
        );
      }

      const videoVersionId = `vv-${input.jobId}-v${assemblyVersion}-${Date.now()}`;
      const qcReportId = `qc-${input.jobId}-v${assemblyVersion}-${Date.now()}`;
      const now = new Date().toISOString();
      const syncedTimeline: Timeline = { ...timeline, totalDuration: syncPlan.targetVideoDurationS };

      this.sqlite.exec('BEGIN IMMEDIATE');
      try {
        assertWorkerFence();

        if (musicDecision.selectedTrack) {
          this.db
            .insert(audioAssets)
            .values({
              id: `mus-${input.jobId}-v${assemblyVersion}-${Date.now()}`,
              jobId: input.jobId,
              scriptVersionId: input.scriptVersionId,
              type: 'MUSIC',
              provider: musicDecision.selectedTrack.source,
              voiceId: null,
              rate: null,
              filePath: musicDecision.selectedTrack.filePath,
              fileChecksum: musicDecision.selectedTrack.sha256,
              durationS: musicDecision.selectedTrack.durationS,
              licenseMetadataJson: JSON.stringify({
                assetId: musicDecision.selectedTrack.assetId,
                licenseInfo: musicDecision.selectedTrack.licenseInfo,
                licenseStatus: musicDecision.selectedTrack.licenseStatus,
                mood: musicDecision.selectedTrack.mood,
              }),
              createdAt: now,
            })
            .run();
        }

        this.db
          .insert(videoVersions)
          .values({
            id: videoVersionId,
            jobId: input.jobId,
            scriptVersionId: input.scriptVersionId,
            storyboardVersionId: input.storyboardVersionId,
            assemblyVersion,
            timelineJson: JSON.stringify(syncedTimeline),
            outputPath,
            width: qcReport.video!.width,
            height: qcReport.video!.height,
            fps: qcReport.video!.fps,
            codec: qcReport.video!.codec,
            pixelFormat: qcReport.video!.pixelFormat,
            durationS: qcReport.video!.durationS,
            fileSizeBytes: qcReport.fileSizeBytes,
            checksumSha256: qcReport.checksumSha256,
            inputHash,
            audioStatus: 'INTEGRATED',
            exportStatus: 'VALIDATED',
            createdAt: now,
          })
          .run();

        this.db
          .insert(qcReports)
          .values({
            id: qcReportId,
            jobId: input.jobId,
            scriptVersionId: input.scriptVersionId,
            videoId: videoVersionId,
            qcVersion: FINAL_RENDER_VERSION,
            overallStatus: 'PENDING_REVIEW',
            checksJson: JSON.stringify({
              automatedQcStatus: qcReport.status,
              loudness: qcReport.loudness,
              issues: qcReport.issues,
              musicDecision,
              mixConfig: mixResult.configSnapshot,
              presentationOffsetS: narrationDelayS,
            }),
            createdAt: now,
          })
          .run();

        this.db
          .insert(jobEventLogs)
          .values({
            id: `evt-final-${input.jobId}-v${assemblyVersion}-${Date.now()}`,
            jobId: input.jobId,
            sceneIndex: null,
            stage: 'FINAL_RENDER_QC',
            level: 'INFO',
            message: `FINAL_VIDEO_RENDERED: v${assemblyVersion} (${musicDecision.mode}, qc=${qcReport.status}, LUFS=${qcReport.loudness.integratedLufs ?? 'n/a'})`,
            createdAt: now,
          })
          .run();

        this.sqlite.exec('COMMIT');
      } catch (err) {
        this.sqlite.exec('ROLLBACK');
        throw err;
      }

      return {
        videoVersionId,
        qcReportId,
        assemblyVersion,
        outputPath,
        assPath,
        srtPath,
        checksumSha256: qcReport.checksumSha256,
        inputHash,
        deduplicated: false,
        musicDecision,
        qcReport,
      };
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
