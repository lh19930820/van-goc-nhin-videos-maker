import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import { AppDatabase, SqliteClient } from '../db/client.js';
import { jobEventLogs, reelJobs, scriptVersions, videoVersions } from '../db/schema.js';
import { LOCKED_VGN_VOICE, SpeechAlignmentResult, SpeechAlignmentResultSchema } from '../domain/audio-schemas.js';
import { AudioOverflowPolicy, NarrationSync, NarrationSyncPlan } from '../engine/narration-sync.js';
import { SubtitleGenerator, SubtitleOptions } from '../engine/subtitle-generator.js';
import { Timeline, TimelineSchema } from '../engine/timeline-builder.js';
import { VideoOutputValidator, VideoValidationResult } from '../engine/video-output-validator.js';

export interface IntegrateNarrationInput {
  jobId: string;
  scriptVersionId: string;
  storyboardVersionId: string;
  sourceVideoPath: string;
  timeline: Timeline;
  audioPath: string;
  alignment: SpeechAlignmentResult;
  outputDir: string;
  overflowPolicy?: AudioOverflowPolicy;
  subtitleOptions?: SubtitleOptions;
  forceRegenerate?: boolean;
}

export interface IntegrateNarrationResult {
  videoVersionId: string;
  assemblyVersion: number;
  outputPath: string;
  assPath: string;
  srtPath: string;
  checksumSha256: string;
  inputHash: string;
  deduplicated: boolean;
  syncPlan: NarrationSyncPlan;
  validation: VideoValidationResult;
}

const MUXER_VERSION = 'NARRATION_SUBTITLE_MUXER_V1';

function escapeFfmpegFilterPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

async function probeAudioDuration(audioPath: string): Promise<number> {
  if (!existsSync(audioPath)) {
    throw new Error(`NarrationSubtitleService: Audio file not found: ${audioPath}`);
  }
  const st = await stat(audioPath);
  if (st.size === 0) {
    throw new Error(`NarrationSubtitleService: Audio file is 0 bytes: ${audioPath}`);
  }

  const durationS = await new Promise<number>((resolve, reject) => {
    const proc = spawn(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', audioPath],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (c: Buffer) => {
      stdout += c.toString('utf-8');
    });
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffprobe audio failed (${code}): ${stderr}`));
      try {
        const parsed = JSON.parse(stdout) as {
          streams?: Array<{ codec_type?: string; duration?: string }>;
          format?: { duration?: string };
        };
        const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');
        if (!audioStream) return reject(new Error('No audio stream found in audioPath'));
        const dur = Number(parsed.format?.duration ?? audioStream.duration ?? 0);
        if (!Number.isFinite(dur) || dur <= 0) return reject(new Error(`Invalid audio duration: ${dur}`));
        resolve(dur);
      } catch (err) {
        reject(err);
      }
    });
  });

  // Full FFmpeg decode check on audio
  await new Promise<void>((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-v', 'error', '-i', audioPath, '-f', 'null', '-'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0 || stderr.trim().length > 0) {
        reject(new Error(`Audio decode failed (${code}): ${stderr.trim()}`));
      } else {
        resolve();
      }
    });
  });

  return durationS;
}

function runFfmpegMux(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', (err) => reject(new Error(`ffmpeg mux spawn failed: ${err.message}`)));
    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`ffmpeg mux exited with code ${code}: ${stderr.slice(-600)}`));
      }
    });
  });
}

export class NarrationSubtitleService {
  private readonly subtitleGen = new SubtitleGenerator();
  private readonly narrationSync = new NarrationSync();
  private readonly validator = new VideoOutputValidator();

  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
  ) {}

  async integrate(input: IntegrateNarrationInput): Promise<IntegrateNarrationResult> {
    const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, input.jobId)).get();
    if (!job) {
      throw new Error(`NarrationSubtitleService: Job not found: ${input.jobId}`);
    }

    const script = this.db
      .select()
      .from(scriptVersions)
      .where(and(eq(scriptVersions.id, input.scriptVersionId), eq(scriptVersions.jobId, input.jobId)))
      .get();
    if (!script || !script.isApproved) {
      throw new Error(
        `NarrationSubtitleService: ScriptVersion ${input.scriptVersionId} not found or not APPROVED`,
      );
    }

    if (!existsSync(input.sourceVideoPath)) {
      throw new Error(`NarrationSubtitleService: Source video not found: ${input.sourceVideoPath}`);
    }

    const timeline = TimelineSchema.parse(input.timeline);
    const rawAlignment = SpeechAlignmentResultSchema.parse(input.alignment);
    const audioDurationS = await probeAudioDuration(input.audioPath);
    const narrationDelayS = input.subtitleOptions?.hookTitle?.displayDuration ?? 0;

    const alignment: SpeechAlignmentResult =
      narrationDelayS > 0
        ? SpeechAlignmentResultSchema.parse({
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
          })
        : rawAlignment;
    const shiftedAudioDurationS = Number((audioDurationS + narrationDelayS).toFixed(3));

    const syncPlan = this.narrationSync.plan(
      timeline,
      alignment,
      shiftedAudioDurationS,
      input.overflowPolicy ?? 'EXTEND_VIDEO',
    );

    const sourceBytes = await readFile(input.sourceVideoPath);
    const sourceChecksum = createHash('sha256').update(sourceBytes).digest('hex');
    const audioBytes = await readFile(input.audioPath);
    const audioChecksum = createHash('sha256').update(audioBytes).digest('hex');

    const inputHash = createHash('sha256')
      .update(
        JSON.stringify({
          sourceChecksum,
          audioChecksum,
          alignment,
          syncPlan,
          voice: LOCKED_VGN_VOICE,
          subtitleOptions: input.subtitleOptions ?? {},
          muxerVersion: MUXER_VERSION,
        }),
      )
      .digest('hex');

    const latest = this.db
      .select()
      .from(videoVersions)
      .where(eq(videoVersions.jobId, input.jobId))
      .orderBy(desc(videoVersions.assemblyVersion))
      .get();
    const assemblyVersion = (latest?.assemblyVersion ?? 0) + 1;

    await mkdir(input.outputDir, { recursive: true });
    const assPath = join(input.outputDir, `${input.jobId}-v${assemblyVersion}.ass`);
    const srtPath = join(input.outputDir, `${input.jobId}-v${assemblyVersion}.srt`);
    const outputPath = join(input.outputDir, `${input.jobId}-v${assemblyVersion}.mp4`);

    if (!input.forceRegenerate) {
      const existing = this.db
        .select()
        .from(videoVersions)
        .where(and(eq(videoVersions.jobId, input.jobId), eq(videoVersions.inputHash, inputHash)))
        .orderBy(desc(videoVersions.assemblyVersion))
        .get();

      if (
        existing &&
        existing.audioStatus === 'INTEGRATED' &&
        (existing.exportStatus === 'VALIDATED' || existing.exportStatus === 'RELEASED') &&
        existsSync(existing.outputPath)
      ) {
        const syncedTimeline: Timeline = { ...timeline, totalDuration: syncPlan.targetVideoDurationS };
        const validation = await this.validator.validate(existing.outputPath, syncedTimeline, {
          width: 1080,
          height: 1920,
          fps: 30,
          expectedChecksumSha256: existing.checksumSha256,
        });
        if (validation.valid && validation.audioStatus === 'INTEGRATED') {
          const existingAss = existing.outputPath.replace(/\.mp4$/i, '.ass');
          const existingSrt = existing.outputPath.replace(/\.mp4$/i, '.srt');
          return {
            videoVersionId: existing.id,
            assemblyVersion: existing.assemblyVersion,
            outputPath: existing.outputPath,
            assPath: existingAss,
            srtPath: existingSrt,
            checksumSha256: existing.checksumSha256,
            inputHash,
            deduplicated: true,
            syncPlan,
            validation,
          };
        }
      }
    }

    const assContent = this.subtitleGen.toAss(alignment, input.subtitleOptions);
    const srtContent = this.subtitleGen.toSrt(alignment, input.subtitleOptions);
    await writeFile(assPath, assContent, 'utf-8');
    await writeFile(srtPath, srtContent, 'utf-8');

    const vFilters: string[] = [];
    if (narrationDelayS > 0 && syncPlan.videoExtendS > 0) {
      const startPad = Math.min(narrationDelayS, syncPlan.videoExtendS);
      const endPad = Math.max(0, Number((syncPlan.videoExtendS - startPad).toFixed(3)));
      if (startPad > 0 && endPad > 0) {
        vFilters.push(`tpad=start_duration=${startPad}:start_mode=clone:stop_duration=${endPad}:stop_mode=clone`);
      } else if (startPad > 0) {
        vFilters.push(`tpad=start_duration=${startPad}:start_mode=clone`);
      }
    } else if (syncPlan.videoExtendS > 0) {
      vFilters.push(`tpad=stop_mode=clone:stop_duration=${syncPlan.videoExtendS}`);
    }
    vFilters.push(`ass='${escapeFfmpegFilterPath(assPath)}'`);
    vFilters.push('scale=in_range=full:out_range=tv', 'format=yuv420p');

    const aFilters: string[] = [];
    if (narrationDelayS > 0) {
      const delayMs = Math.round(narrationDelayS * 1000);
      aFilters.push(`adelay=${delayMs}|${delayMs}`);
    }
    if (syncPlan.audioPadToS !== null || narrationDelayS > 0) {
      aFilters.push(`apad=whole_dur=${syncPlan.targetVideoDurationS}`);
    }

    const args = [
      '-y',
      '-i',
      input.sourceVideoPath,
      '-i',
      input.audioPath,
      '-vf',
      vFilters.join(','),
    ];

    if (aFilters.length > 0) {
      args.push('-af', aFilters.join(','));
    }

    args.push(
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
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-t',
      String(syncPlan.targetVideoDurationS),
      '-movflags',
      '+faststart',
      outputPath,
    );

    await mkdir(dirname(outputPath), { recursive: true });
    await runFfmpegMux(args);

    const syncedTimeline: Timeline = { ...timeline, totalDuration: syncPlan.targetVideoDurationS };
    const validation = await this.validator.validate(outputPath, syncedTimeline, {
      width: 1080,
      height: 1920,
      fps: 30,
      durationToleranceS: 0.6,
    });

    if (!validation.valid || validation.audioStatus !== 'INTEGRATED') {
      throw new Error(
        `NarrationSubtitleService: Output validation failed (${validation.audioStatus}): ${validation.errors.join('; ')}`,
      );
    }

    const videoVersionId = `vv-${input.jobId}-v${assemblyVersion}-${Date.now()}`;
    const now = new Date().toISOString();

    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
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
          width: validation.width,
          height: validation.height,
          fps: validation.fps,
          codec: validation.codec,
          pixelFormat: validation.pixelFormat,
          durationS: validation.durationS,
          fileSizeBytes: validation.fileSizeBytes,
          checksumSha256: validation.checksumSha256,
          inputHash,
          audioStatus: validation.audioStatus,
          exportStatus: 'VALIDATED',
          createdAt: now,
        })
        .run();

      this.db
        .insert(jobEventLogs)
        .values({
          id: `evt-sub-${input.jobId}-v${assemblyVersion}-${Date.now()}`,
          jobId: input.jobId,
          sceneIndex: null,
          stage: 'NARRATION_SUBTITLE_SYNC',
          level: 'INFO',
          message: `NARRATION_SUBTITLE_INTEGRATED: v${assemblyVersion} -> ${outputPath} (voice=${LOCKED_VGN_VOICE.voiceId}, duration=${validation.durationS.toFixed(2)}s)`,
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
      assemblyVersion,
      outputPath,
      assPath,
      srtPath,
      checksumSha256: validation.checksumSha256,
      inputHash,
      deduplicated: false,
      syncPlan,
      validation,
    };
  }
}
