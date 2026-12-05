import { randomUUID } from 'node:crypto';
import { and, asc, eq, isNull, lt, sql } from 'drizzle-orm';
import type { AppDatabase, SqliteClient } from '../db/client.js';
import {
  fanpageConfigs,
  jobEventLogs,
  reelJobs,
  sceneAttempts,
  sceneRecords
} from '../db/schema.js';
import {
  CreateReelJobInput,
  CreateReelJobInputSchema,
  FanpageConfigInput,
  FanpageConfigInputSchema,
  JobStatus
} from '../domain/schemas.js';
import { assertJobTransition, computeInvalidationOnSceneRetry, InvalidationPlan } from '../domain/state-machine.js';

export class JobService {
  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient
  ) {}

  createFanpageConfig(input: FanpageConfigInput) {
    const data = FanpageConfigInputSchema.parse(input);
    const now = new Date().toISOString();
    const id = randomUUID();

    this.db
      .insert(fanpageConfigs)
      .values({
        id,
        slug: data.slug,
        brandName: data.brandName,
        slogan: data.slogan,
        characterReferencePath: data.characterReferencePath,
        styleProfileJson: JSON.stringify(data.styleProfile),
        voiceProvider: data.voiceProvider,
        voiceId: data.voiceId,
        voiceRate: data.voiceRate,
        layoutConfigJson: JSON.stringify(data.layoutConfig),
        musicPolicyJson: JSON.stringify(data.musicPolicy),
        createdAt: now,
        updatedAt: now
      })
      .run();

    return { id, ...data, createdAt: now, updatedAt: now };
  }

  createReelJob(rawInput: CreateReelJobInput) {
    const input = CreateReelJobInputSchema.parse(rawInput);

    const existing = this.db
      .select()
      .from(reelJobs)
      .where(and(eq(reelJobs.fanpageId, input.fanpageId), eq(reelJobs.idempotencyKey, input.idempotencyKey)))
      .get();

    if (existing) {
      return { job: existing, deduplicated: true };
    }

    const fanpage = this.db
      .select()
      .from(fanpageConfigs)
      .where(eq(fanpageConfigs.id, input.fanpageId))
      .get();

    if (!fanpage) {
      throw new Error(`FanpageConfig not found: ${input.fanpageId}`);
    }

    const snapshot = {
      slug: fanpage.slug,
      brandName: fanpage.brandName,
      slogan: fanpage.slogan,
      characterReferencePath: fanpage.characterReferencePath,
      styleProfile: JSON.parse(fanpage.styleProfileJson),
      voiceProvider: fanpage.voiceProvider,
      voiceId: fanpage.voiceId,
      voiceRate: fanpage.voiceRate,
      layoutConfig: JSON.parse(fanpage.layoutConfigJson),
      musicPolicy: JSON.parse(fanpage.musicPolicyJson)
    };

    const now = new Date().toISOString();
    const id = randomUUID();

    this.db
      .insert(reelJobs)
      .values({
        id,
        fanpageId: input.fanpageId,
        idempotencyKey: input.idempotencyKey,
        topic: input.topic,
        referenceMaterial: input.referenceMaterial ?? null,
        configSnapshotJson: JSON.stringify(snapshot),
        status: 'PENDING',
        currentStage: 'TOPIC_INPUT',
        createdAt: now,
        updatedAt: now
      })
      .run();

    this.logJobEvent(id, null, 'TOPIC_INPUT', 'INFO', 'Job created with immutable config snapshot');
    const created = this.db.select().from(reelJobs).where(eq(reelJobs.id, id)).get()!;
    return { job: created, deduplicated: false };
  }

  claimNextJob(workerId: string, nowIso = new Date().toISOString()) {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const candidate = this.db
        .select()
        .from(reelJobs)
        .where(and(eq(reelJobs.status, 'PENDING'), isNull(reelJobs.lockedBy)))
        .orderBy(asc(reelJobs.createdAt))
        .limit(1)
        .get();

      if (!candidate) {
        this.sqlite.exec('COMMIT');
        return null;
      }

      const updated = this.db
        .update(reelJobs)
        .set({
          status: 'RUNNING',
          lockedBy: workerId,
          heartbeatAt: nowIso,
          updatedAt: nowIso
        })
        .where(and(eq(reelJobs.id, candidate.id), eq(reelJobs.status, 'PENDING'), isNull(reelJobs.lockedBy)))
        .run();

      if (updated.changes !== 1) {
        this.sqlite.exec('COMMIT');
        return null;
      }

      this.logJobEvent(candidate.id, null, candidate.currentStage, 'INFO', `Claimed by worker ${workerId}`);
      const claimed = this.db.select().from(reelJobs).where(eq(reelJobs.id, candidate.id)).get()!;
      this.sqlite.exec('COMMIT');
      return claimed;
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    }
  }

  heartbeatJob(jobId: string, workerId: string, nowIso = new Date().toISOString()): boolean {
    const res = this.db
      .update(reelJobs)
      .set({ heartbeatAt: nowIso, updatedAt: nowIso })
      .where(and(eq(reelJobs.id, jobId), eq(reelJobs.status, 'RUNNING'), eq(reelJobs.lockedBy, workerId)))
      .run();
    return res.changes === 1;
  }

  recoverStaleLocks(staleBeforeIso: string, nowIso = new Date().toISOString()): number {
    const res = this.db
      .update(reelJobs)
      .set({
        status: 'PENDING',
        lockedBy: null,
        heartbeatAt: null,
        updatedAt: nowIso
      })
      .where(and(eq(reelJobs.status, 'RUNNING'), lt(reelJobs.heartbeatAt, staleBeforeIso)))
      .run();
    return res.changes;
  }

  cancelJob(jobId: string, nowIso = new Date().toISOString()): void {
    const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get();
    if (!job) throw new Error(`Job not found: ${jobId}`);
    assertJobTransition(job.status as JobStatus, 'CANCELLED');

    this.db
      .update(reelJobs)
      .set({ status: 'CANCELLED', lockedBy: null, heartbeatAt: null, updatedAt: nowIso })
      .where(eq(reelJobs.id, jobId))
      .run();

    this.logJobEvent(jobId, null, job.currentStage, 'WARN', 'Job cancelled by user');
  }

  retryScene(
    sceneId: string,
    providerUsed: string,
    inputSnapshot: Record<string, unknown>,
    nowIso = new Date().toISOString()
  ): { attemptId: string; attemptNumber: number; invalidation: InvalidationPlan } {
    const scene = this.db.select().from(sceneRecords).where(eq(sceneRecords.id, sceneId)).get();
    if (!scene) throw new Error(`Scene not found: ${sceneId}`);

    const maxRow = this.db
      .select({ maxNum: sql<number>`COALESCE(MAX(${sceneAttempts.attemptNumber}), 0)` })
      .from(sceneAttempts)
      .where(eq(sceneAttempts.sceneId, sceneId))
      .get();

    const attemptNumber = (maxRow?.maxNum ?? 0) + 1;
    const attemptId = randomUUID();

    this.db
      .insert(sceneAttempts)
      .values({
        id: attemptId,
        sceneId,
        attemptNumber,
        status: 'PENDING',
        providerUsed,
        inputSnapshotJson: JSON.stringify(inputSnapshot),
        startedAt: nowIso,
        createdAt: nowIso
      })
      .run();

    this.db
      .update(sceneRecords)
      .set({ status: 'PENDING', updatedAt: nowIso })
      .where(eq(sceneRecords.id, sceneId))
      .run();

    this.logJobEvent(
      scene.jobId,
      scene.sceneIndex,
      'SCENE_RETRY',
      'INFO',
      `Created scene_attempt #${attemptNumber} for scene ${scene.sceneIndex}`
    );

    return {
      attemptId,
      attemptNumber,
      invalidation: computeInvalidationOnSceneRetry()
    };
  }

  logJobEvent(
    jobId: string,
    sceneIndex: number | null,
    stage: string,
    level: 'INFO' | 'WARN' | 'ERROR',
    message: string
  ): void {
    this.db
      .insert(jobEventLogs)
      .values({
        id: randomUUID(),
        jobId,
        sceneIndex,
        stage,
        level,
        message,
        createdAt: new Date().toISOString()
      })
      .run();
  }
}
