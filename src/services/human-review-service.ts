import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AppDatabase, SqliteClient } from '../db/client.js';
import {
  humanReviewRecords,
  jobEventLogs,
  qcReports,
  reelJobs,
  scriptVersions,
  videoVersions,
} from '../db/schema.js';
import {
  assertReviewTransition,
  mapActionToTargetStatus,
  ReviewActionSchema,
  ReviewStatus,
} from '../domain/review-state-machine.js';

export const SubmitReviewDecisionSchema = z
  .object({
    videoVersionId: z.string().trim().min(1),
    action: ReviewActionSchema,
    reviewerId: z.string().trim().min(1),
    reason: z.string().trim().optional(),
    targetRegenerationStage: z
      .enum(['SCRIPT_GENERATION', 'STORYBOARD_GENERATION', 'SCENE_ASSEMBLY', 'FINAL_RENDER_QC'])
      .optional(),
    idempotencyKey: z.string().trim().min(1).optional(),
  })
  .superRefine((v, ctx) => {
    if ((v.action === 'REJECT' || v.action === 'REQUEST_REGENERATION') && (!v.reason || v.reason.length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${v.action} requires a clear reason/feedback (at least 3 characters)`,
      });
    }
  });
export type SubmitReviewDecisionInput = z.infer<typeof SubmitReviewDecisionSchema>;

export interface ReviewDecisionResult {
  reviewId: string;
  videoVersionId: string;
  jobId: string;
  reviewStatus: ReviewStatus;
  deduplicated: boolean;
  publishEligible: boolean;
}

export class HumanReviewService {
  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
  ) {}

  createPendingReview(videoVersionId: string, jobId: string, qcReportId: string) {
    const existing = this.db
      .select()
      .from(humanReviewRecords)
      .where(eq(humanReviewRecords.videoVersionId, videoVersionId))
      .get();
    if (existing) {
      return existing;
    }

    const now = new Date().toISOString();
    const id = `rev-${randomUUID()}`;
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .insert(humanReviewRecords)
        .values({
          id,
          videoVersionId,
          jobId,
          qcReportId,
          reviewStatus: 'PENDING_REVIEW',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      this.db
        .insert(jobEventLogs)
        .values({
          id: `evt-rev-${randomUUID()}`,
          jobId,
          sceneIndex: null,
          stage: 'HUMAN_REVIEW',
          level: 'INFO',
          message: `HUMAN_REVIEW_PENDING: videoVersion=${videoVersionId}`,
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

    return this.db.select().from(humanReviewRecords).where(eq(humanReviewRecords.id, id)).get()!;
  }

  submitDecision(rawInput: SubmitReviewDecisionInput): ReviewDecisionResult {
    const input = SubmitReviewDecisionSchema.parse(rawInput);

    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      if (input.idempotencyKey) {
        const dup = this.db
          .select()
          .from(humanReviewRecords)
          .where(eq(humanReviewRecords.idempotencyKey, input.idempotencyKey))
          .get();
        if (dup) {
          this.sqlite.exec('COMMIT');
          return {
            reviewId: dup.id,
            videoVersionId: dup.videoVersionId,
            jobId: dup.jobId,
            reviewStatus: dup.reviewStatus as ReviewStatus,
            deduplicated: true,
            publishEligible: dup.reviewStatus === 'APPROVED',
          };
        }
      }

      const vv = this.db
        .select()
        .from(videoVersions)
        .where(eq(videoVersions.id, input.videoVersionId))
        .get();
      if (!vv) {
        throw new Error(`HumanReviewService: VideoVersion not found: ${input.videoVersionId}`);
      }

      // Stale version protection: only the latest assemblyVersion for this job may be reviewed/approved
      const latestVv = this.db
        .select()
        .from(videoVersions)
        .where(eq(videoVersions.jobId, vv.jobId))
        .orderBy(desc(videoVersions.assemblyVersion))
        .limit(1)
        .get();
      if (latestVv && latestVv.id !== vv.id) {
        throw new Error(
          `StaleVideoVersionError: VideoVersion ${vv.id} (v${vv.assemblyVersion}) is superseded by ${latestVv.id} (v${latestVv.assemblyVersion})`,
        );
      }

      const review = this.db
        .select()
        .from(humanReviewRecords)
        .where(eq(humanReviewRecords.videoVersionId, input.videoVersionId))
        .get();
      if (!review) {
        throw new Error(`HumanReviewService: No PENDING_REVIEW record for ${input.videoVersionId}`);
      }

      const targetStatus = mapActionToTargetStatus(input.action);
      assertReviewTransition(review.reviewStatus as ReviewStatus, targetStatus);

      if (input.action === 'APPROVE') {
        const qc = this.db
          .select()
          .from(qcReports)
          .where(eq(qcReports.id, review.qcReportId))
          .get();
        if (!qc) {
          throw new Error(`QcBlockingError: Missing QC report ${review.qcReportId}`);
        }
        const parsedQc = JSON.parse(qc.checksJson) as { automatedQcStatus?: string };
        if (parsedQc.automatedQcStatus === 'VALIDATION_ERROR') {
          throw new Error(
            `QcBlockingError: Cannot APPROVE videoVersion ${vv.id} while automated QC status is VALIDATION_ERROR`,
          );
        }
        if (vv.exportStatus === 'FAILED') {
          throw new Error(`QcBlockingError: Cannot APPROVE videoVersion ${vv.id} with exportStatus=FAILED`);
        }
      }

      const now = new Date().toISOString();
      const targetStage =
        input.action === 'REQUEST_REGENERATION'
          ? (input.targetRegenerationStage ?? 'SCENE_ASSEMBLY')
          : null;

      const updated = this.db
        .update(humanReviewRecords)
        .set({
          reviewStatus: targetStatus,
          reviewerId: input.reviewerId,
          reviewedAt: now,
          rejectionReason: input.action === 'REJECT' ? input.reason! : null,
          regenerationFeedback: input.action === 'REQUEST_REGENERATION' ? input.reason! : null,
          targetRegenerationStage: targetStage,
          idempotencyKey: input.idempotencyKey ?? null,
          updatedAt: now,
        })
        .where(
          and(
            eq(humanReviewRecords.id, review.id),
            eq(humanReviewRecords.reviewStatus, 'PENDING_REVIEW'),
          ),
        )
        .run();

      if (updated.changes !== 1) {
        throw new Error(`ConcurrentReviewConflict: Review ${review.id} was modified concurrently`);
      }

      if (input.action === 'APPROVE') {
        this.db
          .update(reelJobs)
          .set({ status: 'APPROVED', currentStage: 'APPROVED', updatedAt: now })
          .where(eq(reelJobs.id, vv.jobId))
          .run();
      } else if (input.action === 'REJECT') {
        this.db
          .update(reelJobs)
          .set({ status: 'REJECTED', currentStage: 'REJECTED', updatedAt: now })
          .where(eq(reelJobs.id, vv.jobId))
          .run();
      } else {
        this.db
          .update(reelJobs)
          .set({
            status: 'PENDING',
            currentStage: targetStage!,
            lockedBy: null,
            heartbeatAt: null,
            updatedAt: now,
          })
          .where(eq(reelJobs.id, vv.jobId))
          .run();
      }

      this.db
        .insert(jobEventLogs)
        .values({
          id: `evt-rev-${randomUUID()}`,
          jobId: vv.jobId,
          sceneIndex: null,
          stage: 'HUMAN_REVIEW',
          level: input.action === 'REJECT' ? 'WARN' : 'INFO',
          message: `HUMAN_REVIEW_${targetStatus}: videoVersion=${vv.id} (v${vv.assemblyVersion}) by ${input.reviewerId}${input.reason ? ` — ${input.reason}` : ''}`,
          createdAt: now,
        })
        .run();

      this.sqlite.exec('COMMIT');

      return {
        reviewId: review.id,
        videoVersionId: vv.id,
        jobId: vv.jobId,
        reviewStatus: targetStatus,
        deduplicated: false,
        publishEligible: targetStatus === 'APPROVED',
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

  isPublishEligible(videoVersionId: string): { eligible: boolean; reason: string } {
    const vv = this.db
      .select()
      .from(videoVersions)
      .where(eq(videoVersions.id, videoVersionId))
      .get();
    if (!vv) return { eligible: false, reason: 'VideoVersion not found' };
    if (vv.exportStatus === 'FAILED') {
      return { eligible: false, reason: 'VideoVersion exportStatus is FAILED' };
    }

    const review = this.db
      .select()
      .from(humanReviewRecords)
      .where(eq(humanReviewRecords.videoVersionId, videoVersionId))
      .get();
    if (!review) {
      return { eligible: false, reason: 'No human review record exists' };
    }
    if (review.reviewStatus !== 'APPROVED') {
      return { eligible: false, reason: `Review status is ${review.reviewStatus}, not APPROVED` };
    }

    const qc = this.db.select().from(qcReports).where(eq(qcReports.id, review.qcReportId)).get();
    if (!qc) return { eligible: false, reason: 'Missing QC report' };
    const parsedQc = JSON.parse(qc.checksJson) as { automatedQcStatus?: string };
    if (parsedQc.automatedQcStatus === 'VALIDATION_ERROR') {
      return { eligible: false, reason: 'Automated QC has VALIDATION_ERROR' };
    }

    return { eligible: true, reason: 'Approved by human reviewer and passed automated QC' };
  }

  getReviewPackage(videoVersionId: string) {
    const vv = this.db
      .select()
      .from(videoVersions)
      .where(eq(videoVersions.id, videoVersionId))
      .get();
    if (!vv) return null;

    const review = this.db
      .select()
      .from(humanReviewRecords)
      .where(eq(humanReviewRecords.videoVersionId, videoVersionId))
      .get();
    const qc = review
      ? this.db.select().from(qcReports).where(eq(qcReports.id, review.qcReportId)).get()
      : null;
    const script = this.db
      .select()
      .from(scriptVersions)
      .where(eq(scriptVersions.id, vv.scriptVersionId))
      .get();
    const history = this.db
      .select()
      .from(humanReviewRecords)
      .where(eq(humanReviewRecords.jobId, vv.jobId))
      .orderBy(desc(humanReviewRecords.createdAt))
      .all();

    return {
      videoVersion: vv,
      review: review ?? null,
      qcReport: qc ?? null,
      scriptVersion: script ?? null,
      reviewHistory: history,
    };
  }
}
