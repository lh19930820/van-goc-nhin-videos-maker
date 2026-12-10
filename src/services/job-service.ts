import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { AppDatabase, SqliteClient } from '../db/client.js';
import {
  approvalRecords,
  audioAssets,
  fanpageConfigs,
  humanReviewRecords,
  jobEventLogs,
  publishQueue,
  qcReports,
  reelJobs,
  sceneAttempts,
  sceneRecords,
  scriptVersions,
  videoVersions
} from '../db/schema.js';
import {
  CreateReelJobInput,
  CreateReelJobInputSchema,
  FanpageConfigInput,
  FanpageConfigInputSchema,
  JobStatus
} from '../domain/schemas.js';
import {
  assertJobTransition,
  computeInvalidationOnSceneRetry,
  InvalidationPlan
} from '../domain/state-machine.js';

function isSqliteUniqueConstraintError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    const e = err as { errcode?: number; code?: string; message?: string };
    if (e.errcode === 2067) return true;
    if (e.code === 'ERR_SQLITE_ERROR' && typeof e.message === 'string' && e.message.includes('UNIQUE constraint failed')) {
      return true;
    }
  }
  return false;
}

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
    const now = new Date().toISOString();
    const id = randomUUID();

    try {
      this.sqlite.exec('BEGIN IMMEDIATE');
      const existing = this.db
        .select()
        .from(reelJobs)
        .where(and(eq(reelJobs.fanpageId, input.fanpageId), eq(reelJobs.idempotencyKey, input.idempotencyKey)))
        .get();

      if (existing) {
        this.sqlite.exec('COMMIT');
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
        musicPolicy: JSON.parse(fanpage.musicPolicyJson),
        topicSnapshot: {
          topic: input.topic,
          context: input.context,
          referenceMaterial: input.referenceMaterial ?? null,
          targetDurationSeconds: input.targetDurationSeconds,
          tone: input.tone ?? 'thoughtful-empathetic',
          targetAudience: input.targetAudience,
          preferredAngle: input.preferredAngle,
          coreMessage: input.coreMessage,
          voiceId: input.voiceId ?? fanpage.voiceId,
          capturedAt: now,
        },
      };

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
          leaseGeneration: 0,
          createdAt: now,
          updatedAt: now
        })
        .run();

      this.logJobEvent(id, null, 'TOPIC_INPUT', 'INFO', 'Job created with immutable config snapshot');
      const created = this.db.select().from(reelJobs).where(eq(reelJobs.id, id)).get()!;
      this.sqlite.exec('COMMIT');
      return { job: created, deduplicated: false };
    } catch (err: unknown) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore if already rolled back
      }
      if (isSqliteUniqueConstraintError(err)) {
        const winner = this.db
          .select()
          .from(reelJobs)
          .where(and(eq(reelJobs.fanpageId, input.fanpageId), eq(reelJobs.idempotencyKey, input.idempotencyKey)))
          .get();
        if (winner) {
          return { job: winner, deduplicated: true };
        }
      }
      throw err;
    }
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

      const nextGen = candidate.leaseGeneration + 1;
      const updated = this.db
        .update(reelJobs)
        .set({
          status: 'RUNNING',
          lockedBy: workerId,
          leaseGeneration: nextGen,
          heartbeatAt: nowIso,
          updatedAt: nowIso
        })
        .where(
          and(
            eq(reelJobs.id, candidate.id),
            eq(reelJobs.status, 'PENDING'),
            isNull(reelJobs.lockedBy),
            eq(reelJobs.leaseGeneration, candidate.leaseGeneration)
          )
        )
        .run();

      if (updated.changes !== 1) {
        this.sqlite.exec('COMMIT');
        return null;
      }

      this.logJobEvent(
        candidate.id,
        null,
        candidate.currentStage,
        'INFO',
        `Claimed by worker ${workerId} (lease_generation=${nextGen})`
      );
      const claimed = this.db.select().from(reelJobs).where(eq(reelJobs.id, candidate.id)).get()!;
      this.sqlite.exec('COMMIT');
      return claimed;
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  heartbeatJob(
    jobId: string,
    workerId: string,
    leaseGeneration: number,
    nowIso = new Date().toISOString()
  ): boolean {
    const res = this.db
      .update(reelJobs)
      .set({ heartbeatAt: nowIso, updatedAt: nowIso })
      .where(
        and(
          eq(reelJobs.id, jobId),
          eq(reelJobs.status, 'RUNNING'),
          eq(reelJobs.lockedBy, workerId),
          eq(reelJobs.leaseGeneration, leaseGeneration)
        )
      )
      .run();
    return res.changes === 1;
  }

  updateJobStageWithLease(
    jobId: string,
    workerId: string,
    leaseGeneration: number,
    nextStage: string,
    nowIso = new Date().toISOString()
  ): boolean {
    const res = this.db
      .update(reelJobs)
      .set({ currentStage: nextStage, updatedAt: nowIso })
      .where(
        and(
          eq(reelJobs.id, jobId),
          eq(reelJobs.status, 'RUNNING'),
          eq(reelJobs.lockedBy, workerId),
          eq(reelJobs.leaseGeneration, leaseGeneration)
        )
      )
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

  cancelJob(jobId: string, nowIso = new Date().toISOString()): boolean {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get();
      if (!job) throw new Error(`Job not found: ${jobId}`);
      assertJobTransition(job.status as JobStatus, 'CANCELLED');

      const res = this.db
        .update(reelJobs)
        .set({ status: 'CANCELLED', lockedBy: null, heartbeatAt: null, updatedAt: nowIso })
        .where(and(eq(reelJobs.id, jobId), eq(reelJobs.status, job.status)))
        .run();

      if (res.changes !== 1) {
        this.sqlite.exec('ROLLBACK');
        return false;
      }

      this.logJobEvent(jobId, null, job.currentStage, 'WARN', 'Job cancelled by user');
      this.sqlite.exec('COMMIT');
      return true;
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  getTopicSnapshot(jobId: string): {
    topic: string;
    context?: string;
    referenceMaterial: string | null;
    targetDurationSeconds?: number;
    tone: string;
    targetAudience?: string;
    preferredAngle?: string;
    coreMessage?: string;
    voiceId?: string;
  } {
    const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get();
    if (!job) throw new Error(`Job not found: ${jobId}`);
    try {
      const parsed = JSON.parse(job.configSnapshotJson) as {
        topicSnapshot?: {
          topic?: string;
          context?: string;
          referenceMaterial?: string | null;
          targetDurationSeconds?: number;
          tone?: string;
          targetAudience?: string;
          preferredAngle?: string;
          coreMessage?: string;
          voiceId?: string;
        };
      };
      if (parsed.topicSnapshot?.topic) {
        return {
          topic: parsed.topicSnapshot.topic,
          context: parsed.topicSnapshot.context,
          referenceMaterial: parsed.topicSnapshot.referenceMaterial ?? job.referenceMaterial ?? null,
          targetDurationSeconds: parsed.topicSnapshot.targetDurationSeconds,
          tone: parsed.topicSnapshot.tone ?? 'thoughtful-empathetic',
          targetAudience: parsed.topicSnapshot.targetAudience,
          preferredAngle: parsed.topicSnapshot.preferredAngle,
          coreMessage: parsed.topicSnapshot.coreMessage,
          voiceId: parsed.topicSnapshot.voiceId,
        };
      }
    } catch {
      // Fallback to top-level job.topic if snapshot JSON has legacy shape
    }
    return {
      topic: job.topic,
      referenceMaterial: job.referenceMaterial ?? null,
      tone: 'thoughtful-empathetic',
    };
  }

  retryJob(jobId: string, nowIso = new Date().toISOString()) {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get();
      if (!job) throw new Error(`Job not found: ${jobId}`);
      if (job.status !== 'FAILED') {
        throw new Error(`Invalid job transition: ${job.status} -> PENDING (only FAILED jobs can be retried)`);
      }
      assertJobTransition(job.status as JobStatus, 'PENDING');

      this.db
        .update(reelJobs)
        .set({
          status: 'PENDING',
          lockedBy: null,
          heartbeatAt: null,
          errorMessage: null,
          updatedAt: nowIso,
        })
        .where(eq(reelJobs.id, jobId))
        .run();

      this.logJobEvent(
        jobId,
        null,
        job.currentStage,
        'INFO',
        `Job retried retaining original topic: "${job.topic}"`,
      );
      const updated = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get()!;
      this.sqlite.exec('COMMIT');
      return updated;
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    }
  }

  retryScene(
    sceneId: string,
    providerUsed: string,
    inputSnapshot: Record<string, unknown>,
    nowIso = new Date().toISOString()
  ): { attemptId: string; attemptNumber: number; invalidation: InvalidationPlan } {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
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

      this.sqlite.exec('COMMIT');
      return {
        attemptId,
        attemptNumber,
        invalidation: computeInvalidationOnSceneRetry()
      };
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  deleteJob(jobId: string): { deleted: boolean; jobId: string } {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get();
      if (!job) {
        this.sqlite.exec('ROLLBACK');
        throw new Error(`Job not found: ${jobId}`);
      }
      if (job.status === 'RUNNING' || job.status === 'QC_RUNNING') {
        this.sqlite.exec('ROLLBACK');
        throw new Error(`Không thể xóa job đang chạy (${job.status}). Hãy hủy job trước.`);
      }

      this.db.delete(publishQueue).where(eq(publishQueue.jobId, jobId)).run();
      this.db.delete(humanReviewRecords).where(eq(humanReviewRecords.jobId, jobId)).run();
      this.db.delete(approvalRecords).where(eq(approvalRecords.jobId, jobId)).run();

      const sceneRows = this.db
        .select({ id: sceneRecords.id })
        .from(sceneRecords)
        .where(eq(sceneRecords.jobId, jobId))
        .all();
      const sceneIds = sceneRows.map((s) => s.id);
      if (sceneIds.length > 0) {
        this.db.delete(sceneAttempts).where(inArray(sceneAttempts.sceneId, sceneIds)).run();
      }
      this.db.delete(sceneRecords).where(eq(sceneRecords.jobId, jobId)).run();
      this.db.delete(videoVersions).where(eq(videoVersions.jobId, jobId)).run();
      this.db.delete(qcReports).where(eq(qcReports.jobId, jobId)).run();
      this.db.delete(audioAssets).where(eq(audioAssets.jobId, jobId)).run();
      this.db.delete(scriptVersions).where(eq(scriptVersions.jobId, jobId)).run();
      this.db.delete(jobEventLogs).where(eq(jobEventLogs.jobId, jobId)).run();
      this.db.delete(reelJobs).where(eq(reelJobs.id, jobId)).run();

      this.sqlite.exec('COMMIT');
      return { deleted: true, jobId };
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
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
