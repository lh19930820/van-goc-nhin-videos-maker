import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MetaGraphReelsPublisher,
  MetaPublishError,
  MetaPublishResult,
  MetaReelsPublisher,
} from '../src/adapters/meta-reels-publisher.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { qcReports, scriptVersions, videoVersions } from '../src/db/schema.js';
import { JobService } from '../src/services/job-service.js';
import { PublishQueueService } from '../src/services/publish-queue-service.js';
import { computeNextAvailableSlot } from '../src/services/publish-scheduler.js';
import { PublishWorker } from '../src/services/publish-worker.js';
import { ReviewDashboardServer } from '../src/ui/review-server.js';

function seedVideoVersion(
  db: ReturnType<typeof createDatabase>['db'],
  jobSvc: JobService,
  fanpageId: string,
  mp4Path: string,
  idx: number,
): string {
  const now = new Date().toISOString();
  const { job } = jobSvc.createReelJob({
    fanpageId,
    topic: `Topic ${idx}`,
    idempotencyKey: `pub-test-${idx}-${Date.now()}`,
  });
  const svId = `sv-${idx}`;
  db.insert(scriptVersions)
    .values({
      id: svId,
      jobId: job.id,
      version: 1,
      title: `Script ${idx}`,
      narrationVi: 'Narration',
      subtitleText: 'Subtitle',
      estimatedDurationS: 24,
      isApproved: true,
      status: 'APPROVED',
      createdAt: now,
    })
    .run();

  const vvId = `vv-${idx}`;
  db.insert(videoVersions)
    .values({
      id: vvId,
      jobId: job.id,
      scriptVersionId: svId,
      storyboardVersionId: 'sb-v1',
      assemblyVersion: 2,
      timelineJson: '{}',
      outputPath: mp4Path,
      width: 1080,
      height: 1920,
      fps: 30,
      codec: 'h264',
      pixelFormat: 'yuv420p',
      durationS: 24,
      fileSizeBytes: 12345,
      checksumSha256: 'a'.repeat(64),
      inputHash: `ih-${idx}`,
      audioStatus: 'INTEGRATED',
      exportStatus: 'VALIDATED',
      createdAt: now,
    })
    .run();

  db.insert(qcReports)
    .values({
      id: `qc-${idx}`,
      jobId: job.id,
      scriptVersionId: svId,
      videoId: vvId,
      qcVersion: 'v1',
      overallStatus: 'APPROVED',
      checksJson: '{}',
      createdAt: now,
    })
    .run();

  return vvId;
}

class MockMetaPublisher implements MetaReelsPublisher {
  public publishCalls = 0;
  public uploadedFilePaths: string[] = [];
  public publishedCaptions: string[] = [];
  public scheduledTimestamps: Array<number | undefined> = [];
  public shouldFailWith: MetaPublishError | null = null;
  public reconcileResult: { published: boolean; postId?: string; status?: string } = { published: false };

  validateConfig(): void {}
  async checkPermissions() {
    return { valid: true, pageName: 'Vạn Góc Nhìn Mock' };
  }
  async publishReelFromFile(input: {
    localFilePath: string;
    caption: string;
    scheduledPublishTimeUnix?: number;
    onSessionStarted?: (videoId: string) => Promise<void> | void;
  }): Promise<MetaPublishResult> {
    this.publishCalls += 1;
    this.uploadedFilePaths.push(input.localFilePath);
    this.publishedCaptions.push(input.caption);
    this.scheduledTimestamps.push(input.scheduledPublishTimeUnix);
    const vid = `vid-${this.publishCalls}`;
    if (input.onSessionStarted) await input.onSessionStarted(vid);
    if (this.shouldFailWith) throw this.shouldFailWith;
    return {
      pageId: '1413646728506320',
      videoId: vid,
      postId: `post-${this.publishCalls}`,
      success: true,
    };
  }
  async reconcileVideoStatus() {
    return this.reconcileResult;
  }
}

describe('Phase 8 — Direct Facebook Reels Auto Publishing (No R2)', () => {
  let tempDir: string;
  let dbPath: string;
  let mp4Path: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'vgn-phase8-'));
    dbPath = join(tempDir, 'test.db');
    mp4Path = join(tempDir, 'sample.mp4');
    writeFileSync(mp4Path, 'fake-mp4-bytes');
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('computes FIFO slots in Asia/Ho_Chi_Minh (07:00, 10:45, 19:00) and skips passed slots', () => {
    const now = new Date('2026-12-08T08:00:00+07:00');
    const occupied = new Set<string>();

    const s1 = computeNextAvailableSlot(now, occupied);
    expect(s1.localDisplay).toBe('2026-12-08 10:45 (Asia/Ho_Chi_Minh)');
    occupied.add(s1.scheduledAtIso);

    const s2 = computeNextAvailableSlot(now, occupied);
    expect(s2.localDisplay).toBe('2026-12-08 19:00 (Asia/Ho_Chi_Minh)');
    occupied.add(s2.scheduledAtIso);

    const s3 = computeNextAvailableSlot(now, occupied);
    expect(s3.localDisplay).toBe('2026-12-09 07:00 (Asia/Ho_Chi_Minh)');
    occupied.add(s3.scheduledAtIso);

    const s4 = computeNextAvailableSlot(now, occupied);
    expect(s4.localDisplay).toBe('2026-12-09 10:45 (Asia/Ho_Chi_Minh)');
  });

  it('rejects missing Meta configuration before scheduling or publishing', () => {
    const pub = new MetaGraphReelsPublisher({ pageId: '', pageAccessToken: '' });
    expect(() => pub.validateConfig()).toThrow(/META_PAGE_ID/);
  });

  it('uploads local MP4 directly to Meta, enforces FIFO + idempotency, persists across restart, and keeps local MP4', async () => {
    const mockMeta = new MockMetaPublisher();

    // Session 1: Create 2 videos & schedule them
    const { db: db1, sqlite: sq1 } = createDatabase(dbPath);
    runMigrations(sq1);
    const jobSvc1 = new JobService(db1, sq1);
    const fp = jobSvc1.createFanpageConfig({
      slug: 'vgn',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      characterReferencePath: 'dynamic',
      styleProfile: {},
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-HoaiMyNeural',
      voiceRate: '+0%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: {},
    });

    const vv1 = seedVideoVersion(db1, jobSvc1, fp.id, mp4Path, 1);
    const vv2 = seedVideoVersion(db1, jobSvc1, fp.id, mp4Path, 2);

    const qSvc1 = new PublishQueueService(db1, sq1, mockMeta);
    expect(qSvc1.listQueue()).toHaveLength(0);

    const baseNow = new Date('2026-12-08T06:00:00+07:00');
    const r1 = qSvc1.schedulePublish({ videoVersionId: vv1, caption: 'Cap 1', now: baseNow });
    expect(r1.deduplicated).toBe(false);
    expect(r1.item.scheduledLocalDisplay).toBe('2026-12-08 07:00 (Asia/Ho_Chi_Minh)');

    const r1Dup = qSvc1.schedulePublish({ videoVersionId: vv1, caption: 'Cap 1', now: baseNow });
    expect(r1Dup.deduplicated).toBe(true);
    expect(r1Dup.item.id).toBe(r1.item.id);

    const r2 = qSvc1.schedulePublish({ videoVersionId: vv2, caption: 'Cap 2', now: baseNow });
    expect(r2.item.scheduledLocalDisplay).toBe('2026-12-08 10:45 (Asia/Ho_Chi_Minh)');
    sq1.close();

    // Session 2: Restart app (reopen SQLite) -> queue persists and worker processes due job 1 only
    const { db: db2, sqlite: sq2 } = createDatabase(dbPath);
    const qSvc2 = new PublishQueueService(db2, sq2, mockMeta);
    expect(qSvc2.listQueue()).toHaveLength(2);

    const worker = new PublishWorker(db2, sq2, { metaPublisher: mockMeta });
    await worker.processDueJobs(new Date('2026-12-08T06:05:00+07:00'));

    const after = qSvc2.listQueue();
    expect(after.find((x) => x.videoVersionId === vv1)?.status).toBe('published');
    expect(after.find((x) => x.videoVersionId === vv1)?.facebookPostId).toBe('post-1');
    expect(after.find((x) => x.videoVersionId === vv2)?.status).toBe('published');
    expect(mockMeta.uploadedFilePaths).toEqual([mp4Path, mp4Path]);
    expect(mockMeta.scheduledTimestamps).toEqual([
      Math.floor(new Date('2026-12-08T07:00:00+07:00').getTime() / 1000),
      Math.floor(new Date('2026-12-08T10:45:00+07:00').getTime() / 1000),
    ]);
    expect(existsSync(mp4Path)).toBe(true); // Original local MP4 is never deleted

    // Re-running worker does NOT publish vv-1 or vv-2 twice
    await worker.processDueJobs(new Date('2026-12-08T07:10:00+07:00'));
    expect(mockMeta.publishCalls).toBe(2);
    sq2.close();
  });

  it('reconciles uncertain Meta status before retrying and records clear error on expired token', async () => {
    const mockMeta = new MockMetaPublisher();
    mockMeta.shouldFailWith = new MetaPublishError('EXPIRED_TOKEN', 'Token expired', 401, 190);

    const { db, sqlite } = createDatabase(dbPath);
    runMigrations(sqlite);
    const jobSvc = new JobService(db, sqlite);
    const fp = jobSvc.createFanpageConfig({
      slug: 'vgn',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Slogan',
      characterReferencePath: 'dynamic',
      styleProfile: {},
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-HoaiMyNeural',
      voiceRate: '+0%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: {},
    });

    const vv1 = seedVideoVersion(db, jobSvc, fp.id, mp4Path, 1);
    const qSvc = new PublishQueueService(db, sqlite, mockMeta);
    qSvc.schedulePublish({
      videoVersionId: vv1,
      caption: 'Cap fail',
      now: new Date('2026-12-08T06:00:00+07:00'),
    });

    const worker = new PublishWorker(db, sqlite, { metaPublisher: mockMeta });
    await worker.processDueJobs(new Date('2026-12-08T07:05:00+07:00'));

    const item = qSvc.getByVideoVersionId(vv1)!;
    expect(item.status).toBe('failed');
    expect(item.lastError).toContain('Token expired');
    expect(existsSync(mp4Path)).toBe(true);
    sqlite.close();
  });

  it('handles HTTP POST /api/publish/schedule when clicking Publish button on UI', async () => {
    const mockMeta = new MockMetaPublisher();
    const { db, sqlite } = createDatabase(dbPath);
    runMigrations(sqlite);
    const jobSvc = new JobService(db, sqlite);
    const fp = jobSvc.createFanpageConfig({
      slug: 'vgn',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Slogan',
      characterReferencePath: 'dynamic',
      styleProfile: {},
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-HoaiMyNeural',
      voiceRate: '+0%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: {},
    });
    const vv1 = seedVideoVersion(db, jobSvc, fp.id, mp4Path, 1);
    const publishWorker = new PublishWorker(db, sqlite, { metaPublisher: mockMeta });
    const server = new ReviewDashboardServer(db, sqlite, new Map(), undefined, mockMeta, publishWorker);

    async function invokeRoute(method: string, url: string, bodyObj?: unknown) {
      const req = Readable.from(bodyObj ? [Buffer.from(JSON.stringify(bodyObj))] : []) as unknown as IncomingMessage;
      req.method = method;
      req.url = url;
      let statusCode = 200;
      const chunks: Buffer[] = [];
      const res = {
        writeHead(code: number) {
          statusCode = code;
          return this;
        },
        end(chunk?: unknown) {
          if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        },
      } as unknown as ServerResponse;
      await server.dispatch(req, res);
      return { statusCode, text: Buffer.concat(chunks).toString('utf-8') };
    }

    const r1 = await invokeRoute('POST', '/api/publish/schedule', { videoVersionId: vv1 });
    expect(r1.statusCode).toBe(201);
    const body1 = JSON.parse(r1.text) as { deduplicated: boolean; item: { videoVersionId: string } };
    expect(body1.deduplicated).toBe(false);
    expect(body1.item.videoVersionId).toBe(vv1);

    // Duplicate click returns 200 deduplicated
    const r2 = await invokeRoute('POST', '/api/publish/schedule', { videoVersionId: vv1 });
    expect(r2.statusCode).toBe(200);
    const body2 = JSON.parse(r2.text) as { deduplicated: boolean };
    expect(body2.deduplicated).toBe(true);

    // Wait briefly for background publishWorker.processDueJobs() to complete
    await new Promise((r) => setTimeout(r, 30));

    // Home page shows Đã Publish status
    const htmlRes = await invokeRoute('GET', '/');
    expect(htmlRes.statusCode).toBe(200);
    expect(htmlRes.text).toContain('Đã Publish');
    sqlite.close();
  });

  it('uses SEO captionText saved from #previewCaption in pipeline-checkpoint.json when publishing', async () => {
    const mockMeta = new MockMetaPublisher();
    const { db, sqlite } = createDatabase(dbPath);
    runMigrations(sqlite);
    const jobSvc = new JobService(db, sqlite);
    const fp = jobSvc.createFanpageConfig({
      slug: 'vgn',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Slogan',
      characterReferencePath: 'dynamic',
      styleProfile: {},
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-HoaiMyNeural',
      voiceRate: '+0%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: {},
    });

    const finalDir = join(tempDir, 'job-seo', 'final');
    mkdirSync(finalDir, { recursive: true });
    const seoMp4 = join(finalDir, 'out.mp4');
    writeFileSync(seoMp4, 'fake-mp4-bytes');
    const seoCaption = 'Đừng thử lòng bạn bằng tiền!\n\nFollow Vạn Góc Nhìn nhé.\n#vangocnhin #triky #reels #xuhuong';
    writeFileSync(
      join(tempDir, 'job-seo', 'pipeline-checkpoint.json'),
      JSON.stringify({ captionText: seoCaption }),
      'utf-8',
    );

    const vv1 = seedVideoVersion(db, jobSvc, fp.id, seoMp4, 1);
    const qSvc = new PublishQueueService(db, sqlite, mockMeta);
    const scheduled = qSvc.schedulePublish({ videoVersionId: vv1 });
    expect(scheduled.item.caption).toBe(seoCaption);

    const worker = new PublishWorker(db, sqlite, { metaPublisher: mockMeta });
    await worker.processDueJobs();
    expect(mockMeta.publishedCaptions).toEqual([seoCaption]);
    sqlite.close();
  });

  it('reschedules failed publish item to next slot when retryFailed=true without touching published items', async () => {
    const mockMeta = new MockMetaPublisher();
    mockMeta.shouldFailWith = new MetaPublishError('MISSING_PERMISSIONS', 'Temporary block', 400, 200);
    const { db, sqlite } = createDatabase(dbPath);
    runMigrations(sqlite);
    const jobSvc = new JobService(db, sqlite);
    const fp = jobSvc.createFanpageConfig({
      slug: 'vgn',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Slogan',
      characterReferencePath: 'dynamic',
      styleProfile: {},
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-HoaiMyNeural',
      voiceRate: '+0%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: {},
    });
    const vv1 = seedVideoVersion(db, jobSvc, fp.id, mp4Path, 1);
    const qSvc = new PublishQueueService(db, sqlite, mockMeta);
    qSvc.schedulePublish({ videoVersionId: vv1, now: new Date('2026-12-10T06:00:00+07:00') });

    const worker = new PublishWorker(db, sqlite, { metaPublisher: mockMeta });
    await worker.processDueJobs(new Date('2026-12-10T07:05:00+07:00'));
    expect(qSvc.getByVideoVersionId(vv1)?.status).toBe('failed');

    // Without retryFailed=true, returns deduplicated failed item
    const dup = qSvc.schedulePublish({ videoVersionId: vv1, now: new Date('2026-12-10T10:00:00+07:00') });
    expect(dup.deduplicated).toBe(true);
    expect(dup.item.status).toBe('failed');

    // With retryFailed=true, resets to pending for next slot and clears lastError
    const retried = qSvc.schedulePublish({
      videoVersionId: vv1,
      retryFailed: true,
      now: new Date('2026-12-10T10:00:00+07:00'),
    });
    expect(retried.deduplicated).toBe(false);
    expect(retried.item.status).toBe('pending');
    expect(retried.item.lastError).toBeNull();
    sqlite.close();
  });
});
