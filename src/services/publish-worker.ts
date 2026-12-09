import { randomUUID } from 'node:crypto';
import { asc, eq, inArray } from 'drizzle-orm';
import {
  MetaGraphReelsPublisher,
  MetaPublishError,
  MetaReelsPublisher,
} from '../adapters/meta-reels-publisher.js';
import { AppDatabase, SqliteClient } from '../db/client.js';
import { jobEventLogs, publishQueue, videoVersions } from '../db/schema.js';

export interface PublishWorkerOptions {
  metaPublisher?: MetaReelsPublisher;
  pollIntervalMs?: number;
  maxAttempts?: number;
}

export class PublishWorker {
  private readonly meta: MetaReelsPublisher;
  private readonly pollIntervalMs: number;
  private readonly maxAttempts: number;
  private timer: NodeJS.Timeout | null = null;
  private processing = false;

  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
    options: PublishWorkerOptions = {},
  ) {
    this.meta = options.metaPublisher ?? new MetaGraphReelsPublisher();
    this.pollIntervalMs = options.pollIntervalMs ?? 15000;
    this.maxAttempts = options.maxAttempts ?? 3;
  }

  start(): void {
    if (this.timer) return;
    void this.processDueJobs();
    this.timer = setInterval(() => {
      void this.processDueJobs();
    }, this.pollIntervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private logEvent(jobId: string, level: 'INFO' | 'WARN' | 'ERROR', message: string): void {
    this.db
      .insert(jobEventLogs)
      .values({
        id: `evt-pubw-${randomUUID()}`,
        jobId,
        sceneIndex: null,
        stage: 'FINAL_QC',
        level,
        message,
        createdAt: new Date().toISOString(),
      })
      .run();
  }

  /**
   * Processes all due pending jobs (and recovers interrupted uploading/publishing jobs
   * after restart, reconciling uncertain publishing outcomes with Meta before retrying).
   */
  async processDueJobs(now: Date = new Date()): Promise<number> {
    if (this.processing) return 0;
    this.processing = true;
    let processedCount = 0;

    try {
      const candidates = this.db
        .select()
        .from(publishQueue)
        .where(inArray(publishQueue.status, ['pending', 'uploading', 'publishing']))
        .orderBy(asc(publishQueue.scheduledAt), asc(publishQueue.createdAt))
        .all();

      const nowMs = now.getTime();
      for (const item of candidates) {
        processedCount += 1;
        await this.processSingleJob(item.id, nowMs);
      }
    } finally {
      this.processing = false;
    }

    return processedCount;
  }

  private async processSingleJob(queueId: string, nowMs: number = Date.now()): Promise<void> {
    const row = this.db.select().from(publishQueue).where(eq(publishQueue.id, queueId)).get();
    if (!row || row.status === 'published' || row.status === 'cancelled' || row.status === 'failed') {
      return;
    }

    // Reconcile uncertain outcome with Meta before retrying
    if ((row.status === 'uploading' || row.status === 'publishing') && row.facebookVideoId) {
      try {
        const rec = await this.meta.reconcileVideoStatus(row.facebookVideoId);
        if (rec.published) {
          const nowIso = new Date().toISOString();
          this.db
            .update(publishQueue)
            .set({
              status: 'published',
              facebookPostId: rec.postId ?? row.facebookVideoId,
              publishedAt: nowIso,
              lastError: null,
              updatedAt: nowIso,
            })
            .where(eq(publishQueue.id, row.id))
            .run();
          this.logEvent(row.jobId, 'INFO', `Reconciled confirmed Meta publish for ${row.videoVersionId}`);
          return;
        }
      } catch {
        // Proceed with controlled retry if reconcile cannot confirm
      }
    }

    const vv = this.db
      .select()
      .from(videoVersions)
      .where(eq(videoVersions.id, row.videoVersionId))
      .get();
    if (!vv) {
      this.db
        .update(publishQueue)
        .set({
          status: 'failed',
          lastError: `VideoVersion not found: ${row.videoVersionId}`,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(publishQueue.id, row.id))
        .run();
      return;
    }

    const nextAttempt = row.attemptCount + 1;

    try {
      this.meta.validateConfig();

      // Upload local MP4 directly to Meta Graph API (3-phase binary upload)
      this.db
        .update(publishQueue)
        .set({
          status: 'uploading',
          attemptCount: nextAttempt,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(publishQueue.id, row.id))
        .run();

      const scheduledMs = new Date(row.scheduledAt).getTime();
      const scheduledPublishTimeUnix =
        scheduledMs >= nowMs + 10 * 60 * 1000 ? Math.floor(scheduledMs / 1000) : undefined;

      const pubRes = await this.meta.publishReelFromFile({
        localFilePath: vv.outputPath,
        caption: row.caption,
        scheduledPublishTimeUnix,
        onSessionStarted: (videoId) => {
          this.db
            .update(publishQueue)
            .set({
              status: 'publishing',
              facebookVideoId: videoId,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(publishQueue.id, row.id))
            .run();
        },
      });

      if (!pubRes.success) {
        throw new Error('Meta Reels API did not confirm successful publishing');
      }

      const publishedAt = new Date().toISOString();
      this.db
        .update(publishQueue)
        .set({
          status: 'published',
          facebookPageId: pubRes.pageId,
          facebookVideoId: pubRes.videoId,
          facebookPostId: pubRes.postId,
          publishedAt,
          lastError: null,
          updatedAt: publishedAt,
        })
        .where(eq(publishQueue.id, row.id))
        .run();
      this.logEvent(
        row.jobId,
        'INFO',
        `Published Reel directly to Facebook Page ${pubRes.pageId} (videoId=${pubRes.videoId}, postId=${pubRes.postId})`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        err instanceof MetaPublishError ? err.category === 'TRANSIENT' : /5\d\d|timeout|network/i.test(msg);
      const shouldFail = !isTransient || nextAttempt >= this.maxAttempts;

      this.db
        .update(publishQueue)
        .set({
          status: shouldFail ? 'failed' : 'pending',
          lastError: msg,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(publishQueue.id, row.id))
        .run();
      this.logEvent(row.jobId, 'ERROR', `Publish attempt #${nextAttempt} failed: ${msg}`);
    }
  }
}
