import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { jobEventLogs, reelJobs } from '../src/db/schema.js';
import { JobService } from '../src/services/job-service.js';
import { ReviewDashboardServer } from '../src/ui/review-server.js';
import { renderTopicInputPageHtml } from '../src/ui/topic-input-page.js';

describe('Video Production FIFO Job Queue & Progress API', () => {
  let dir: string;
  let ctx: ReturnType<typeof createDatabase>;
  let jobSvc: JobService;
  let fanpageId: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vgn-queue-'));
    ctx = createDatabase(join(dir, 'test.db'));
    runMigrations(ctx.sqlite);
    jobSvc = new JobService(ctx.db, ctx.sqlite);
    const fp = jobSvc.createFanpageConfig({
      slug: 'vgn-q',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      characterReferencePath: 'assets/characters/official/reference/official-character-reference.jpg',
      styleProfile: {},
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-NamMinhNeural',
      voiceRate: '+10%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: { mode: 'licensed_only' },
    });
    fanpageId = fp.id;
  });

  afterEach(() => {
    ctx.sqlite.close();
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // ignore Windows lock
    }
  });

  it('1. getVideoQueueStatus returns real progress from checkpoint/events, FIFO queued jobs, and excludes DRAFT_PREVIEW', () => {
    const j1 = jobSvc.createReelJob({ fanpageId, idempotencyKey: 'key-q-1', topic: 'Video A - Cha mẹ già đi' }).job;
    const j2 = jobSvc.createReelJob({ fanpageId, idempotencyKey: 'key-q-2', topic: 'Video B - Tình bạn và tiền bạc' }).job;
    const j3 = jobSvc.createReelJob({ fanpageId, idempotencyKey: 'key-q-3', topic: 'Video C - Áp lực công sở' }).job;
    const jDraft = jobSvc.createReelJob({ fanpageId, idempotencyKey: 'key-q-draft', topic: 'Draft chưa duyệt' }).job;

    // Put jDraft in DRAFT_PREVIEW hold
    ctx.db.update(reelJobs).set({ lockedBy: 'DRAFT_PREVIEW' }).where(eq(reelJobs.id, jDraft.id)).run();

    // Put j1 into RUNNING at VISUAL_ASSET_GENERATION without checkpoint first -> progressPercent must be null (never fake!)
    ctx.db
      .update(reelJobs)
      .set({ status: 'RUNNING', currentStage: 'VISUAL_ASSET_GENERATION', lockedBy: 'worker-1' })
      .where(eq(reelJobs.id, j1.id))
      .run();

    const server = new ReviewDashboardServer(ctx.db, ctx.sqlite, undefined, {
      getOutputBaseDir: () => dir,
    } as never);

    const statusNoCp = server.getVideoQueueStatus();
    expect(statusNoCp.activeJob?.id).toBe(j1.id);
    expect(statusNoCp.activeJob?.stepLabel).toBe('5. Tạo hình ảnh');
    expect(statusNoCp.activeJob?.progressPercent).toBeNull();
    expect(statusNoCp.queuedJobs.map((q) => q.id)).toEqual([j2.id, j3.id]);
    expect(statusNoCp.queuedJobs.map((q) => q.queuePosition)).toEqual([2, 3]);
    expect(statusNoCp.counts).toEqual({ processing: 1, queued: 2, total: 3 });

    // Write real checkpoint + 2 IMAGE_GENERATION events out of 5 scenes
    const j1Dir = join(dir, j1.id);
    mkdirSync(j1Dir, { recursive: true });
    writeFileSync(
      join(j1Dir, 'pipeline-checkpoint.json'),
      JSON.stringify({
        jobId: j1.id,
        completedStages: [
          'TOPIC_INPUT',
          'SCRIPT_GENERATION',
          'SCRIPT_QUALITY_VALIDATION',
          'HOOK_TITLE_GENERATION',
          'STORYBOARD_GENERATION',
        ],
        storyboard: { scenes: [{}, {}, {}, {}, {}] },
      }),
      'utf-8',
    );
    ctx.db
      .insert(jobEventLogs)
      .values([
        { id: 'e1', jobId: j1.id, sceneIndex: 0, stage: 'IMAGE_GENERATION', level: 'INFO', message: 'ok', createdAt: new Date().toISOString() },
        { id: 'e2', jobId: j1.id, sceneIndex: 1, stage: 'IMAGE_GENERATION', level: 'INFO', message: 'ok', createdAt: new Date().toISOString() },
      ])
      .run();

    const statusWithCp = server.getVideoQueueStatus();
    expect(statusWithCp.activeJob?.subDetail).toBe('Ảnh 2/5');
    expect(statusWithCp.activeJob?.progressPercent).toBeGreaterThan(25);
    expect(statusWithCp.activeJob?.progressPercent).toBeLessThan(50);

    // Cancelling j2 removes it from queuedJobs cleanly
    expect(jobSvc.cancelJob(j2.id)).toBe(true);
    const afterCancel = server.getVideoQueueStatus();
    expect(afterCancel.queuedJobs.map((q) => q.id)).toEqual([j3.id]);
    expect(afterCancel.counts).toEqual({ processing: 1, queued: 1, total: 2 });
  });

  it('2. TopicInputPage renders Job Queue panel and Start lại button for PENDING jobs', () => {
    const html = renderTopicInputPageHtml({
      fanpageId,
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      jobs: [
        {
          id: 'job-pending-1',
          topic: 'Test pending',
          status: 'PENDING',
          currentStage: 'CHARACTER_ANIMATION',
          createdAt: '2026-12-09T00:00:00.000Z',
          latestVideoVersionId: null,
        },
      ],
    });
    expect(html).toContain('id="jobQueueCard"');
    expect(html).toContain('/api/jobs/queue');
    expect(html).toContain('Start lại');
    expect(html).toContain('startPendingJob');
  });

  it('3. POST /api/jobs/:id/start clears old checkpoint and resets currentStage to TOPIC_INPUT to restart from scratch', async () => {
    const job = jobSvc.createReelJob({ fanpageId, idempotencyKey: 'key-restart-1', topic: 'Chủ đề test start lại' }).job;
    ctx.db
      .update(reelJobs)
      .set({ currentStage: 'CHARACTER_ANIMATION', lockedBy: 'DRAFT_PREVIEW' })
      .where(eq(reelJobs.id, job.id))
      .run();

    const jobDir = join(dir, job.id);
    mkdirSync(jobDir, { recursive: true });
    const cpPath = join(jobDir, 'pipeline-checkpoint.json');
    writeFileSync(cpPath, JSON.stringify({ jobId: job.id, completedStages: ['TOPIC_INPUT', 'SCRIPT_GENERATION'] }), 'utf-8');

    let triggered = false;
    const server = new ReviewDashboardServer(ctx.db, ctx.sqlite, undefined, {
      getOutputBaseDir: () => dir,
      trigger: () => {
        triggered = true;
      },
    } as never);

    let statusCode = 0;
    let bodyText = '';
    await server.dispatch(
      { method: 'POST', url: `/api/jobs/${job.id}/start`, headers: {} } as never,
      {
        writeHead(code: number) {
          statusCode = code;
        },
        end(chunk?: string) {
          bodyText += chunk ?? '';
        },
      } as never,
    );

    expect(statusCode).toBe(200);
    expect(triggered).toBe(true);
    expect(existsSync(cpPath)).toBe(false);
    const updated = JSON.parse(bodyText) as { ok: boolean; job: { currentStage: string; lockedBy: string | null } };
    expect(updated.ok).toBe(true);
    expect(updated.job.currentStage).toBe('TOPIC_INPUT');
    expect(updated.job.lockedBy).toBeNull();
  });

  it('4. deleteJob deletes PENDING/FAILED job and child logs via DELETE /api/jobs/:id, and TopicInputPage renders Xóa button', async () => {
    const jPending = jobSvc.createReelJob({
      fanpageId,
      topic: 'Chủ đề đang chạy',
      idempotencyKey: 'del-running',
    }).job;
    const jToDelete = jobSvc.createReelJob({
      fanpageId,
      topic: 'Chủ đề cần xóa',
      idempotencyKey: 'del-pending',
    }).job;
    jobSvc.claimNextJob('w1'); // claims jPending -> RUNNING

    const html = renderTopicInputPageHtml({
      fanpageId,
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      jobs: [
        { id: jToDelete.id, topic: 'Chủ đề cần xóa', status: 'PENDING', currentStage: 'TOPIC_INPUT', createdAt: new Date().toISOString(), latestVideoVersionId: null },
        { id: jPending.id, topic: 'Chủ đề đang chạy', status: 'RUNNING', currentStage: 'IMAGE_GENERATION', createdAt: new Date().toISOString(), latestVideoVersionId: null },
      ],
    });
    expect(html).toContain(`deleteHistoryJob('${jToDelete.id}', this)`);
    expect(html).not.toContain(`deleteHistoryJob('${jPending.id}', this)`);

    const server = new ReviewDashboardServer(ctx.db, ctx.sqlite);
    let delRunningCode = 0;
    await server.dispatch(
      { method: 'DELETE', url: `/api/jobs/${jPending.id}`, headers: {} } as never,
      { writeHead(c: number) { delRunningCode = c; }, end() {} } as never,
    );
    expect(delRunningCode).toBe(400);

    let delPendingCode = 0;
    let delPendingBody = '';
    await server.dispatch(
      { method: 'DELETE', url: `/api/jobs/${jToDelete.id}`, headers: {} } as never,
      { writeHead(c: number) { delPendingCode = c; }, end(s?: string) { delPendingBody += s ?? ''; } } as never,
    );
    expect(delPendingCode).toBe(200);
    expect(JSON.parse(delPendingBody).deleted).toBe(true);
  });
});
