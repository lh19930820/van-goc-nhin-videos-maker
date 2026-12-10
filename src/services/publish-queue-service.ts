import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { asc, eq, inArray } from 'drizzle-orm';
import { MetaReelsPublisher } from '../adapters/meta-reels-publisher.js';
import { AppDatabase, SqliteClient } from '../db/client.js';
import { jobEventLogs, publishQueue, reelJobs, scriptVersions, videoVersions } from '../db/schema.js';
import {
  computeNextAvailableSlot,
  DEFAULT_PUBLISH_TIMEZONE,
  formatInHoChiMinh,
} from './publish-scheduler.js';

export type PublishQueueStatus =
  | 'pending'
  | 'uploading'
  | 'publishing'
  | 'published'
  | 'failed'
  | 'cancelled';

export interface PublishQueueItemView {
  id: string;
  jobId: string;
  videoVersionId: string;
  topic: string;
  caption: string;
  coverPath: string | null;
  scheduledAt: string;
  scheduledLocalDisplay: string;
  timezone: string;
  status: PublishQueueStatus;
  queuePosition: number | null;
  attemptCount: number;
  lastError: string | null;
  r2ObjectKey: string | null;
  r2PublicUrl: string | null;
  facebookPageId: string | null;
  facebookVideoId: string | null;
  facebookPostId: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SchedulePublishInput {
  videoVersionId: string;
  caption?: string;
  now?: Date;
  retryFailed?: boolean;
}

export interface SchedulePublishResult {
  item: PublishQueueItemView;
  deduplicated: boolean;
}

export class PublishQueueService {
  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
    private readonly metaPublisher?: MetaReelsPublisher,
  ) {}

  private resolveDefaultCaptionAndCover(
    videoOutputPath: string,
    jobId: string,
    scriptVersionId: string,
  ): { caption: string; coverPath: string | null } {
    const jobDir = dirname(dirname(videoOutputPath));
    const cpPath = join(jobDir, 'pipeline-checkpoint.json');
    let caption = '';
    if (existsSync(cpPath)) {
      try {
        const cp = JSON.parse(readFileSync(cpPath, 'utf-8')) as { captionText?: string };
        if (typeof cp.captionText === 'string' && cp.captionText.trim()) {
          caption = cp.captionText.trim();
        }
      } catch {
        // ignore parse error
      }
    }
    if (!caption) {
      const sv = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, scriptVersionId)).get();
      const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get();
      caption = sv?.title
        ? `${sv.title}\n\n#vangocnhin #reels #xuhuong`
        : `${job?.topic ?? 'Vạn Góc Nhìn'}\n\n#vangocnhin #reels #xuhuong`;
    }

    const coverCandidates = [
      join(jobDir, 'cover', 'cover-preview.jpg'),
      join(jobDir, 'cover', 'cover.png'),
    ];
    const coverPath = coverCandidates.find((p) => existsSync(p)) ?? null;
    return { caption, coverPath };
  }

  private toView(
    row: typeof publishQueue.$inferSelect,
    topic: string,
    queuePosition: number | null,
  ): PublishQueueItemView {
    return {
      id: row.id,
      jobId: row.jobId,
      videoVersionId: row.videoVersionId,
      topic,
      caption: row.caption,
      coverPath: row.coverPath ?? null,
      scheduledAt: row.scheduledAt,
      scheduledLocalDisplay: formatInHoChiMinh(new Date(row.scheduledAt)).display,
      timezone: row.timezone,
      status: row.status as PublishQueueStatus,
      queuePosition,
      attemptCount: row.attemptCount,
      lastError: row.lastError ?? null,
      r2ObjectKey: row.r2ObjectKey ?? null,
      r2PublicUrl: row.r2PublicUrl ?? null,
      facebookPageId: row.facebookPageId ?? null,
      facebookVideoId: row.facebookVideoId ?? null,
      facebookPostId: row.facebookPostId ?? null,
      publishedAt: row.publishedAt ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  schedulePublish(input: SchedulePublishInput): SchedulePublishResult {
    this.metaPublisher?.validateConfig();

    const now = input.now ?? new Date();
    const nowIso = now.toISOString();

    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const vv = this.db
        .select()
        .from(videoVersions)
        .where(eq(videoVersions.id, input.videoVersionId))
        .get();
      if (!vv) {
        throw new Error(`VideoVersion not found: ${input.videoVersionId}`);
      }
      if (vv.audioStatus !== 'INTEGRATED') {
        throw new Error(
          `VideoVersion ${input.videoVersionId} is not ready for publishing (audioStatus=${vv.audioStatus})`,
        );
      }

      const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, vv.jobId)).get();
      const topic = job?.topic ?? '';

      const existing = this.db
        .select()
        .from(publishQueue)
        .where(eq(publishQueue.videoVersionId, input.videoVersionId))
        .get();
      const canReschedule =
        existing &&
        (existing.status === 'cancelled' || (input.retryFailed === true && existing.status === 'failed'));
      if (existing && !canReschedule) {
        this.sqlite.exec('COMMIT');
        const all = this.listQueue();
        const found = all.find((x) => x.id === existing.id);
        return {
          item: found ?? this.toView(existing, topic, null),
          deduplicated: true,
        };
      }

      const activeRows = this.db
        .select()
        .from(publishQueue)
        .where(inArray(publishQueue.status, ['pending', 'uploading', 'publishing', 'published']))
        .all();
      const occupiedSlots = new Set(activeRows.map((r) => r.scheduledAt));

      const slot = computeNextAvailableSlot(now, occupiedSlots, DEFAULT_PUBLISH_TIMEZONE);
      const defaults = this.resolveDefaultCaptionAndCover(vv.outputPath, vv.jobId, vv.scriptVersionId);
      const caption = input.caption?.trim() || defaults.caption;

      const id = existing ? existing.id : `pub-${randomUUID()}`;
      if (canReschedule && existing) {
        this.db
          .update(publishQueue)
          .set({
            caption,
            coverPath: defaults.coverPath,
            scheduledAt: slot.scheduledAtIso,
            timezone: slot.timezone,
            status: 'pending',
            attemptCount: 0,
            lastError: null,
            updatedAt: nowIso,
          })
          .where(eq(publishQueue.id, existing.id))
          .run();
      } else {
        this.db
          .insert(publishQueue)
          .values({
            id,
            jobId: vv.jobId,
            videoVersionId: vv.id,
            caption,
            coverPath: defaults.coverPath,
            scheduledAt: slot.scheduledAtIso,
            timezone: slot.timezone,
            status: 'pending',
            attemptCount: 0,
            lastError: null,
            r2ObjectKey: null,
            r2PublicUrl: null,
            facebookPageId: null,
            facebookVideoId: null,
            facebookPostId: null,
            publishedAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .run();
      }

      this.db
        .insert(jobEventLogs)
        .values({
          id: `evt-pub-${randomUUID()}`,
          jobId: vv.jobId,
          sceneIndex: null,
          stage: 'FINAL_QC',
          level: 'INFO',
          message: `Scheduled Reel publish for ${vv.id} at ${slot.localDisplay} (queueId=${id})`,
          createdAt: nowIso,
        })
        .run();

      this.sqlite.exec('COMMIT');

      const queue = this.listQueue();
      const created = queue.find((x) => x.id === id)!;
      return { item: created, deduplicated: false };
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  getByVideoVersionId(videoVersionId: string): PublishQueueItemView | null {
    const queue = this.listQueue();
    return queue.find((q) => q.videoVersionId === videoVersionId) ?? null;
  }

  listQueue(): PublishQueueItemView[] {
    const rows = this.db
      .select()
      .from(publishQueue)
      .orderBy(asc(publishQueue.scheduledAt), asc(publishQueue.createdAt))
      .all();

    let activePos = 0;
    return rows.map((row) => {
      const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, row.jobId)).get();
      const isActive =
        row.status === 'pending' || row.status === 'uploading' || row.status === 'publishing';
      const pos = isActive ? ++activePos : null;
      return this.toView(row, job?.topic ?? '', pos);
    });
  }

  cancelPublish(queueId: string): PublishQueueItemView {
    const row = this.db.select().from(publishQueue).where(eq(publishQueue.id, queueId)).get();
    if (!row) throw new Error(`PublishQueue item not found: ${queueId}`);
    if (row.status === 'published' || row.status === 'publishing' || row.status === 'uploading') {
      throw new Error(`Cannot cancel publish job in status "${row.status}"`);
    }
    const nowIso = new Date().toISOString();
    this.db
      .update(publishQueue)
      .set({ status: 'cancelled', updatedAt: nowIso })
      .where(eq(publishQueue.id, queueId))
      .run();
    const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, row.jobId)).get();
    const updated = this.db.select().from(publishQueue).where(eq(publishQueue.id, queueId)).get()!;
    return this.toView(updated, job?.topic ?? '', null);
  }
}
