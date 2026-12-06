import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import { AppDatabase, SqliteClient } from '../db/client.js';
import { jobEventLogs, sceneAttempts, sceneRecords } from '../db/schema.js';
import { getAnimationClip } from '../domain/animation-clips.js';
import { CONCEPT_A_RIG_DEFINITION, RigDefinition } from '../domain/rig-schemas.js';
import { Storyboard, StoryboardScene } from '../domain/storyboard-schemas.js';
import { AnimationEngine } from '../engine/animation-engine.js';
import { AnimationRenderer, RenderResult } from '../engine/animation-renderer.js';

export interface AnimateSceneInput {
  jobId: string;
  scriptVersionId: string;
  scene: StoryboardScene;
  outputDir: string;
  format?: 'mp4' | 'gif';
  fps?: number;
  width?: number;
  height?: number;
  rig?: RigDefinition;
}

export interface AnimateSceneResult {
  sceneId: string;
  sceneIndex: number;
  clipAssetPath: string;
  checksumSha256: string;
  inputHash: string;
  deduplicated: boolean;
  frameCount: number;
  durationS: number;
}

export interface AnimateStoryboardResult {
  jobId: string;
  animatedScenes: AnimateSceneResult[];
  skippedScenes: number[];
}

const PROVIDER_NAME = 'RIG_2D_ENGINE_V1';

export class RigAnimationService {
  private readonly engine = new AnimationEngine();
  private readonly renderer = new AnimationRenderer();

  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
  ) {}

  private computeInputHash(payload: {
    rigId: string;
    actionId: string;
    durationS: number;
    fps: number;
    width: number;
    height: number;
    format: 'mp4' | 'gif';
  }): string {
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  /**
   * Animates a single RIG_2D scene from a Storyboard, with inputHash deduplication
   * and transactional persistence in scene_records, scene_attempts, and job_event_logs.
   */
  async animateScene(input: AnimateSceneInput): Promise<AnimateSceneResult> {
    const {
      jobId,
      scriptVersionId,
      scene,
      outputDir,
      format = 'mp4',
      fps = 30,
      width = 540,
      height = 960,
      rig = CONCEPT_A_RIG_DEFINITION,
    } = input;

    if (scene.animationMode !== '2D_RIG') {
      throw new Error(
        `RigAnimationService only handles 2D_RIG scenes; scene ${scene.sceneIndex} has mode ${scene.animationMode}`,
      );
    }

    const clip = getAnimationClip(scene.characterAction);
    const inputHash = this.computeInputHash({
      rigId: rig.rigId,
      actionId: clip.actionId,
      durationS: scene.estimatedDurationSeconds,
      fps,
      width,
      height,
      format,
    });

    const existingScene = this.db
      .select()
      .from(sceneRecords)
      .where(and(eq(sceneRecords.jobId, jobId), eq(sceneRecords.sceneIndex, scene.sceneIndex)))
      .get();

    if (existingScene && existingScene.clipAssetPath && existsSync(existingScene.clipAssetPath)) {
      const lastAttempt = this.db
        .select()
        .from(sceneAttempts)
        .where(eq(sceneAttempts.sceneId, existingScene.id))
        .orderBy(desc(sceneAttempts.attemptNumber))
        .get();

      if (lastAttempt && lastAttempt.status === 'COMPLETED') {
        try {
          const snapshot = JSON.parse(lastAttempt.inputSnapshotJson) as {
            inputHash?: string;
            checksumSha256?: string;
            frameCount?: number;
          };
          if (snapshot.inputHash === inputHash && snapshot.checksumSha256) {
            return {
              sceneId: existingScene.id,
              sceneIndex: scene.sceneIndex,
              clipAssetPath: existingScene.clipAssetPath,
              checksumSha256: snapshot.checksumSha256,
              inputHash,
              deduplicated: true,
              frameCount: snapshot.frameCount ?? Math.round(scene.estimatedDurationSeconds * fps),
              durationS: scene.estimatedDurationSeconds,
            };
          }
        } catch {
          // Ignore malformed snapshot and re-render
        }
      }
    }

    this.engine.loadRig(rig);
    this.engine.loadClip(clip);
    const frames = this.engine.evaluateFrames(fps, scene.estimatedDurationSeconds);

    const outputPath = join(
      outputDir,
      `scene-${String(scene.sceneIndex).padStart(2, '0')}-${clip.actionId}.${format}`,
    );

    const startedAt = new Date().toISOString();
    const renderResult: RenderResult = await this.renderer.renderToFile(rig, frames, {
      width,
      height,
      fps,
      format,
      actionId: clip.actionId,
      outputPath,
    });
    const completedAt = new Date().toISOString();

    const sceneId = existingScene?.id ?? `scene-${jobId}-${scene.sceneIndex}`;
    const rigKeyframesJson = JSON.stringify(clip.keyframes);
    const inputSnapshotJson = JSON.stringify({
      inputHash,
      rigId: rig.rigId,
      actionId: clip.actionId,
      durationS: scene.estimatedDurationSeconds,
      fps,
      width,
      height,
      format,
      frameCount: renderResult.frameCount,
      checksumSha256: renderResult.checksumSha256,
    });

    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const now = new Date().toISOString();

      if (existingScene) {
        this.db
          .update(sceneRecords)
          .set({
            rigKeyframesJson,
            clipAssetPath: renderResult.outputPath,
            providerUsed: PROVIDER_NAME,
            status: 'COMPLETED',
            updatedAt: now,
          })
          .where(eq(sceneRecords.id, sceneId))
          .run();
      } else {
        this.db
          .insert(sceneRecords)
          .values({
            id: sceneId,
            jobId,
            scriptVersionId,
            sceneIndex: scene.sceneIndex,
            narrationSegment: scene.dialogueText,
            durationS: scene.estimatedDurationSeconds,
            animationMode: scene.animationMode,
            imagePrompt: scene.animationPrompt,
            rigKeyframesJson,
            clipAssetPath: renderResult.outputPath,
            providerUsed: PROVIDER_NAME,
            status: 'COMPLETED',
            createdAt: now,
            updatedAt: now,
          })
          .run();
      }

      const prevAttempts = this.db
        .select()
        .from(sceneAttempts)
        .where(eq(sceneAttempts.sceneId, sceneId))
        .all();
      const attemptNumber = prevAttempts.length + 1;

      this.db
        .insert(sceneAttempts)
        .values({
          id: `sa-${sceneId}-${attemptNumber}-${Date.now()}`,
          sceneId,
          attemptNumber,
          status: 'COMPLETED',
          providerUsed: PROVIDER_NAME,
          inputSnapshotJson,
          outputAssetPath: renderResult.outputPath,
          startedAt,
          completedAt,
          createdAt: now,
        })
        .run();

      this.db
        .insert(jobEventLogs)
        .values({
          id: `evt-rig-${sceneId}-${attemptNumber}-${Date.now()}`,
          jobId,
          sceneIndex: scene.sceneIndex,
          stage: 'VISUAL_ANIMATION',
          level: 'INFO',
          message: `RIG_2D_SCENE_RENDERED: ${clip.actionId} -> ${renderResult.outputPath} (${renderResult.frameCount} frames)`,
          createdAt: now,
        })
        .run();

      this.sqlite.exec('COMMIT');
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    }

    return {
      sceneId,
      sceneIndex: scene.sceneIndex,
      clipAssetPath: renderResult.outputPath,
      checksumSha256: renderResult.checksumSha256,
      inputHash,
      deduplicated: false,
      frameCount: renderResult.frameCount,
      durationS: scene.estimatedDurationSeconds,
    };
  }

  /**
   * Animates all RIG_2D scenes in a Storyboard. Non-RIG_2D scenes (e.g. AI_I2V) are skipped.
   */
  async animateStoryboard(
    jobId: string,
    scriptVersionId: string,
    storyboard: Storyboard,
    outputDir: string,
    format: 'mp4' | 'gif' = 'mp4',
  ): Promise<AnimateStoryboardResult> {
    const animatedScenes: AnimateSceneResult[] = [];
    const skippedScenes: number[] = [];

    for (const scene of storyboard.scenes) {
      if (scene.animationMode !== '2D_RIG') {
        skippedScenes.push(scene.sceneIndex);
        continue;
      }
      const res = await this.animateScene({
        jobId,
        scriptVersionId,
        scene,
        outputDir,
        format,
      });
      animatedScenes.push(res);
    }

    return {
      jobId,
      animatedScenes,
      skippedScenes,
    };
  }
}
