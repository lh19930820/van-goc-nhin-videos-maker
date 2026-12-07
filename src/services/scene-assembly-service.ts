import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import { AppDatabase, SqliteClient } from '../db/client.js';
import { jobEventLogs, reelJobs, sceneRecords, scriptVersions, videoVersions } from '../db/schema.js';
import { OFFICIAL_CONCEPT_A_PROFILE, Storyboard, StoryboardSchema } from '../domain/storyboard-schemas.js';
import { VGN_REEL_LAYOUT_V1 } from '../config/reel-layout.js';
import { RenderedSceneSegment, SceneRenderer } from '../engine/scene-renderer.js';
import { CameraMotion, SceneAssetInput, Timeline, TimelineBuilder, TransitionType } from '../engine/timeline-builder.js';
import { VideoComposer } from '../engine/video-composer.js';
import { VideoOutputValidator, VideoValidationResult } from '../engine/video-output-validator.js';

export interface SceneOverrideInput {
  sceneIndex: number;
  transitionIn?: TransitionType;
  transitionOut?: TransitionType;
  transitionDurationS?: number;
  cameraMotion?: CameraMotion;
  expectedImageChecksumSha256?: string;
  expectedAnimationChecksumSha256?: string;
}

export interface AssembleVideoInput {
  jobId: string;
  scriptVersionId: string;
  storyboardVersionId: string;
  storyboard: Storyboard;
  outputDir: string;
  width?: number;
  height?: number;
  fps?: number;
  forceRegenerate?: boolean;
  workerId?: string;
  leaseGeneration?: number;
  preferSceneImages?: boolean;
  sceneOverrides?: SceneOverrideInput[];
}

export interface AssembleVideoResult {
  videoVersionId: string;
  jobId: string;
  scriptVersionId: string;
  storyboardVersionId: string;
  assemblyVersion: number;
  outputPath: string;
  checksumSha256: string;
  inputHash: string;
  deduplicated: boolean;
  timeline: Timeline;
  validation: VideoValidationResult;
}

const COMPOSER_VERSION = 'SCENE_COMPOSER_V1';

async function sha256File(filePath: string): Promise<string> {
  const bytes = await readFile(filePath);
  return createHash('sha256').update(bytes).digest('hex');
}

export class SceneAssemblyService {
  private readonly timelineBuilder = new TimelineBuilder();
  private readonly sceneRenderer = new SceneRenderer();
  private readonly videoComposer = new VideoComposer();
  private readonly validator = new VideoOutputValidator();

  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
  ) {}

  async assemble(input: AssembleVideoInput): Promise<AssembleVideoResult> {
    const width = input.width ?? VGN_REEL_LAYOUT_V1.canvas.width;
    const height = input.height ?? VGN_REEL_LAYOUT_V1.canvas.height;
    const fps = input.fps ?? VGN_REEL_LAYOUT_V1.canvas.fps;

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
          `StaleWorkerFencingError: Worker ${input.workerId ?? 'unknown'} (lease_generation=${input.leaseGeneration ?? 'none'}) no longer holds active lease for job ${input.jobId}`,
        );
      }
    };

    // 1. Validate Job & Approved Script Version
    const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, input.jobId)).get();
    if (!job) {
      throw new Error(`SceneAssemblyService: Job not found: ${input.jobId}`);
    }
    assertWorkerFence();

    const script = this.db
      .select()
      .from(scriptVersions)
      .where(
        and(
          eq(scriptVersions.id, input.scriptVersionId),
          eq(scriptVersions.jobId, input.jobId),
        ),
      )
      .get();
    if (!script) {
      throw new Error(
        `SceneAssemblyService: ScriptVersion ${input.scriptVersionId} not found for job ${input.jobId}`,
      );
    }
    if (!script.isApproved) {
      throw new Error(
        `SceneAssemblyService: ScriptVersion ${input.scriptVersionId} is not APPROVED`,
      );
    }

    // 2. Validate Storyboard & Scene Records
    const storyboard = StoryboardSchema.parse(input.storyboard);
    if (storyboard.jobId !== input.jobId || storyboard.scriptVersionId !== input.scriptVersionId) {
      throw new Error('SceneAssemblyService: Storyboard jobId/scriptVersionId mismatch');
    }
    if (storyboard.characterProfileId !== OFFICIAL_CONCEPT_A_PROFILE.id) {
      throw new Error(
        `SceneAssemblyService: Storyboard characterProfileId "${storyboard.characterProfileId}" does not match locked "${OFFICIAL_CONCEPT_A_PROFILE.id}"`,
      );
    }

    const dbScenes = this.db
      .select()
      .from(sceneRecords)
      .where(
        and(
          eq(sceneRecords.jobId, input.jobId),
          eq(sceneRecords.scriptVersionId, input.scriptVersionId),
        ),
      )
      .all();

    if (dbScenes.length !== storyboard.scenes.length) {
      throw new Error(
        `SceneAssemblyService: Expected ${storyboard.scenes.length} scene_records, found ${dbScenes.length}`,
      );
    }

    const dbSceneByIndex = new Map(dbScenes.map((s) => [s.sceneIndex, s]));
    const overrideByIndex = new Map((input.sceneOverrides ?? []).map((o) => [o.sceneIndex, o]));

    // 3. Resolve & verify Scene Assets
    const sceneInputs: SceneAssetInput[] = [];
    for (const sbScene of storyboard.scenes) {
      const rec = dbSceneByIndex.get(sbScene.sceneIndex);
      if (!rec) {
        throw new Error(`SceneAssemblyService: Missing scene_record for sceneIndex ${sbScene.sceneIndex}`);
      }

      const ov = overrideByIndex.get(sbScene.sceneIndex);
      const imagePath = rec.imageAssetPath ?? undefined;
      const animPath = input.preferSceneImages && imagePath ? undefined : (rec.clipAssetPath ?? undefined);

      if (!imagePath && !animPath) {
        throw new Error(
          `SceneAssemblyService: Scene ${sbScene.sceneIndex} has neither imageAssetPath nor clipAssetPath`,
        );
      }

      let imageChecksum: string | undefined;
      if (imagePath) {
        if (!existsSync(imagePath)) {
          throw new Error(`SceneAssemblyService: Missing Image Asset: ${imagePath}`);
        }
        imageChecksum = await sha256File(imagePath);
        if (ov?.expectedImageChecksumSha256 && imageChecksum !== ov.expectedImageChecksumSha256) {
          throw new Error(
            `SceneAssemblyService: Image checksum mismatch for scene ${sbScene.sceneIndex}`,
          );
        }
      }

      let animChecksum: string | undefined;
      if (animPath) {
        if (!existsSync(animPath)) {
          throw new Error(`SceneAssemblyService: Missing Animation Asset: ${animPath}`);
        }
        animChecksum = await sha256File(animPath);
        if (
          ov?.expectedAnimationChecksumSha256 &&
          animChecksum !== ov.expectedAnimationChecksumSha256
        ) {
          throw new Error(
            `SceneAssemblyService: Animation checksum mismatch for scene ${sbScene.sceneIndex}`,
          );
        }
      }

      sceneInputs.push({
        sceneIndex: sbScene.sceneIndex,
        durationS: rec.durationS,
        imageAssetPath: imagePath,
        imageChecksumSha256: imageChecksum,
        animationAssetPath: animPath,
        animationChecksumSha256: animChecksum,
        transitionIn: ov?.transitionIn,
        transitionOut: ov?.transitionOut,
        transitionDurationS: ov?.transitionDurationS,
        cameraMotion: ov?.cameraMotion,
      });
    }

    // 4. Build & Validate Timeline
    const timeline = this.timelineBuilder.build(storyboard, sceneInputs);

    // 5. Compute canonical inputHash
    const inputHash = createHash('sha256')
      .update(
        JSON.stringify({
          scriptVersionId: input.scriptVersionId,
          storyboardVersionId: input.storyboardVersionId,
          timeline,
          composerVersion: COMPOSER_VERSION,
          outputConfig: { width, height, fps, codec: 'h264', pixelFormat: 'yuv420p' },
        }),
      )
      .digest('hex');

    // 6. Deduplicate if not forceRegenerate
    if (!input.forceRegenerate) {
      const existing = this.db
        .select()
        .from(videoVersions)
        .where(
          and(
            eq(videoVersions.jobId, input.jobId),
            eq(videoVersions.inputHash, inputHash),
          ),
        )
        .orderBy(desc(videoVersions.assemblyVersion))
        .get();

      if (
        existing &&
        (existing.exportStatus === 'VALIDATED' || existing.exportStatus === 'RELEASED') &&
        existsSync(existing.outputPath)
      ) {
        const validation = await this.validator.validate(existing.outputPath, timeline, {
          width,
          height,
          fps,
          expectedChecksumSha256: existing.checksumSha256,
        });
        if (validation.valid) {
          return {
            videoVersionId: existing.id,
            jobId: input.jobId,
            scriptVersionId: input.scriptVersionId,
            storyboardVersionId: input.storyboardVersionId,
            assemblyVersion: existing.assemblyVersion,
            outputPath: existing.outputPath,
            checksumSha256: existing.checksumSha256,
            inputHash,
            deduplicated: true,
            timeline,
            validation,
          };
        }
      }
    }

    // 7. Determine next assemblyVersion (never overwrite old versions)
    const latest = this.db
      .select()
      .from(videoVersions)
      .where(eq(videoVersions.jobId, input.jobId))
      .orderBy(desc(videoVersions.assemblyVersion))
      .get();
    const assemblyVersion = (latest?.assemblyVersion ?? 0) + 1;

    const tempDir = join(input.outputDir, `.tmp-${input.jobId}-v${assemblyVersion}-${Date.now()}`);
    const finalOutputPath = join(
      input.outputDir,
      `${input.jobId}-v${assemblyVersion}.mp4`,
    );

    try {
      const segments: RenderedSceneSegment[] = [];
      for (const tScene of timeline.scenes) {
        const segPath = join(tempDir, `scene-${String(tScene.sceneIndex).padStart(2, '0')}.mp4`);
        const seg = await this.sceneRenderer.renderScene(tScene, segPath, { width, height, fps });
        segments.push(seg);
      }

      const composed = await this.videoComposer.compose(segments, {
        outputPath: finalOutputPath,
        tempDir,
        fps,
      });

      const validation = await this.validator.validate(composed.outputPath, timeline, {
        width,
        height,
        fps,
        expectedChecksumSha256: composed.checksumSha256,
      });

      if (!validation.valid) {
        throw new Error(
          `SceneAssemblyService: Output validation failed: ${validation.errors.join('; ')}`,
        );
      }

      const videoVersionId = `vv-${input.jobId}-v${assemblyVersion}-${Date.now()}`;
      const now = new Date().toISOString();

      this.sqlite.exec('BEGIN IMMEDIATE');
      try {
        assertWorkerFence();
        this.db
          .insert(videoVersions)
          .values({
            id: videoVersionId,
            jobId: input.jobId,
            scriptVersionId: input.scriptVersionId,
            storyboardVersionId: input.storyboardVersionId,
            assemblyVersion,
            timelineJson: JSON.stringify(timeline),
            outputPath: composed.outputPath,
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
            id: `evt-asm-${input.jobId}-v${assemblyVersion}-${Date.now()}`,
            jobId: input.jobId,
            sceneIndex: null,
            stage: 'SCENE_ASSEMBLY',
            level: 'INFO',
            message: `VIDEO_VERSION_ASSEMBLED: v${assemblyVersion} -> ${composed.outputPath} (${validation.durationS.toFixed(2)}s, ${validation.audioStatus})`,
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
        jobId: input.jobId,
        scriptVersionId: input.scriptVersionId,
        storyboardVersionId: input.storyboardVersionId,
        assemblyVersion,
        outputPath: composed.outputPath,
        checksumSha256: composed.checksumSha256,
        inputHash,
        deduplicated: false,
        timeline,
        validation,
      };
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
