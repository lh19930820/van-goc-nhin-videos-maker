import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  fanpageConfigs,
  humanReviewRecords,
  qcReports,
  reelJobs,
  scriptVersions,
  videoVersions,
} from '../src/db/schema.js';
import { assertReviewTransition } from '../src/domain/review-state-machine.js';
import { HumanReviewService } from '../src/services/human-review-service.js';
import { ReviewDashboardServer } from '../src/ui/review-server.js';

function seedJobAndVideo(
  dbPath: string,
  opts: { qcStatus?: 'QUALITY_PASS' | 'QUALITY_WARNING' | 'VALIDATION_ERROR' } = {},
) {
  const { db, sqlite } = createDatabase(dbPath);
  runMigrations(sqlite);

  const now = new Date().toISOString();
  db.insert(fanpageConfigs)
    .values({
      id: 'fp-1',
      slug: 'van-goc-nhin',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      characterReferencePath: 'official-character-reference.jpg',
      styleProfileJson: '{}',
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-NamMinhNeural',
      voiceRate: '0%',
      layoutConfigJson: '{}',
      musicPolicyJson: '{}',
      createdAt: now,
      updatedAt: now,
    })
    .run();

  db.insert(reelJobs)
    .values({
      id: 'job-7f-1',
      fanpageId: 'fp-1',
      idempotencyKey: 'idem-7f-1',
      topic: 'Im lặng',
      status: 'RUNNING',
      currentStage: 'HUMAN_REVIEW',
      configSnapshotJson: '{}',
      createdAt: now,
      updatedAt: now,
    })
    .run();

  db.insert(scriptVersions)
    .values({
      id: 'sv-7f-1',
      jobId: 'job-7f-1',
      version: 1,
      title: 'Im lặng',
      narrationVi: 'Đôi khi im lặng làm xa cách.',
      subtitleText: 'Đôi khi im lặng làm xa cách.',
      estimatedDurationS: 16,
      isApproved: true,
      createdAt: now,
    })
    .run();

  const mp4Path = join(
    process.cwd(),
    'assets',
    'experiments',
    'phase7e-poc',
    'job-7e-final-v2.mp4',
  );

  db.insert(videoVersions)
    .values({
      id: 'vv-7f-1',
      jobId: 'job-7f-1',
      scriptVersionId: 'sv-7f-1',
      storyboardVersionId: 'sb-v1',
      assemblyVersion: 1,
      timelineJson: '{}',
      outputPath: mp4Path,
      width: 1080,
      height: 1920,
      fps: 30,
      codec: 'h264',
      pixelFormat: 'yuv420p',
      durationS: 16,
      fileSizeBytes: 623381,
      checksumSha256: 'a'.repeat(64),
      inputHash: 'hash-vv-1',
      audioStatus: 'INTEGRATED',
      exportStatus: 'VALIDATED',
      createdAt: now,
    })
    .run();

  db.insert(qcReports)
    .values({
      id: 'qc-7f-1',
      jobId: 'job-7f-1',
      scriptVersionId: 'sv-7f-1',
      videoId: 'vv-7f-1',
      qcVersion: 'FINAL_RENDER_V1',
      overallStatus: 'PENDING_REVIEW',
      checksJson: JSON.stringify({
        automatedQcStatus: opts.qcStatus ?? 'QUALITY_PASS',
        issues: opts.qcStatus === 'VALIDATION_ERROR' ? [{ message: 'Audio clipping' }] : [],
        loudness: { integratedLufs: -18.7, truePeakDbTp: -5.4 },
      }),
      createdAt: now,
    })
    .run();

  return { db, sqlite };
}

describe('Phase 7F — Human Approval Workflow', () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'vgn-rev-7f-'));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('enforces review state machine transitions', () => {
    expect(() => assertReviewTransition('PENDING_REVIEW', 'APPROVED')).not.toThrow();
    expect(() => assertReviewTransition('APPROVED', 'REJECTED')).toThrow(/Invalid review state transition/);
    expect(() => assertReviewTransition('REJECTED', 'APPROVED')).toThrow(/Invalid review state transition/);
  });

  it('blocks approval when automated QC has VALIDATION_ERROR', () => {
    const { db, sqlite } = seedJobAndVideo(join(tempDir, 'qc-block.sqlite'), {
      qcStatus: 'VALIDATION_ERROR',
    });
    try {
      const svc = new HumanReviewService(db, sqlite);
      svc.createPendingReview('vv-7f-1', 'job-7f-1', 'qc-7f-1');

      expect(() =>
        svc.submitDecision({
          videoVersionId: 'vv-7f-1',
          action: 'APPROVE',
          reviewerId: 'editor-1',
        }),
      ).toThrow(/QcBlockingError/);
      expect(svc.isPublishEligible('vv-7f-1').eligible).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it('handles APPROVE, idempotency, double-approval rejection, and publish eligibility', () => {
    const { db, sqlite } = seedJobAndVideo(join(tempDir, 'approve.sqlite'));
    try {
      const svc = new HumanReviewService(db, sqlite);
      svc.createPendingReview('vv-7f-1', 'job-7f-1', 'qc-7f-1');

      expect(svc.isPublishEligible('vv-7f-1').eligible).toBe(false);

      const res = svc.submitDecision({
        videoVersionId: 'vv-7f-1',
        action: 'APPROVE',
        reviewerId: 'editor-1',
        idempotencyKey: 'idem-approve-1',
      });
      expect(res.reviewStatus).toBe('APPROVED');
      expect(res.publishEligible).toBe(true);
      expect(res.deduplicated).toBe(false);
      expect(svc.isPublishEligible('vv-7f-1').eligible).toBe(true);

      // Same idempotencyKey deduplicates
      const dup = svc.submitDecision({
        videoVersionId: 'vv-7f-1',
        action: 'APPROVE',
        reviewerId: 'editor-1',
        idempotencyKey: 'idem-approve-1',
      });
      expect(dup.deduplicated).toBe(true);

      // Different key on already-approved version fails state transition
      expect(() =>
        svc.submitDecision({
          videoVersionId: 'vv-7f-1',
          action: 'REJECT',
          reviewerId: 'editor-2',
          reason: 'Too late',
        }),
      ).toThrow(/Invalid review state transition/);
    } finally {
      sqlite.close();
    }
  });

  it('handles REQUEST_REGENERATION, protects stale versions, and requires new review for v2', () => {
    const { db, sqlite } = seedJobAndVideo(join(tempDir, 'regen.sqlite'));
    try {
      const svc = new HumanReviewService(db, sqlite);
      svc.createPendingReview('vv-7f-1', 'job-7f-1', 'qc-7f-1');

      const regen = svc.submitDecision({
        videoVersionId: 'vv-7f-1',
        action: 'REQUEST_REGENERATION',
        reviewerId: 'editor-1',
        reason: 'Adjust subtitle phrasing on scene 2',
        targetRegenerationStage: 'SCENE_ASSEMBLY',
      });
      expect(regen.reviewStatus).toBe('REGENERATION_REQUESTED');
      expect(svc.isPublishEligible('vv-7f-1').eligible).toBe(false);

      // Add v2
      const now = new Date().toISOString();
      db.insert(videoVersions)
        .values({
          id: 'vv-7f-2',
          jobId: 'job-7f-1',
          scriptVersionId: 'sv-7f-1',
          storyboardVersionId: 'sb-v1',
          assemblyVersion: 2,
          timelineJson: '{}',
          outputPath: 'v2.mp4',
          width: 1080,
          height: 1920,
          fps: 30,
          codec: 'h264',
          pixelFormat: 'yuv420p',
          durationS: 16,
          fileSizeBytes: 623381,
          checksumSha256: 'b'.repeat(64),
          inputHash: 'hash-vv-2',
          audioStatus: 'INTEGRATED',
          exportStatus: 'VALIDATED',
          createdAt: now,
        })
        .run();

      db.insert(qcReports)
        .values({
          id: 'qc-7f-2',
          jobId: 'job-7f-1',
          scriptVersionId: 'sv-7f-1',
          videoId: 'vv-7f-2',
          qcVersion: 'FINAL_RENDER_V1',
          overallStatus: 'PENDING_REVIEW',
          checksJson: JSON.stringify({ automatedQcStatus: 'QUALITY_PASS', issues: [] }),
          createdAt: now,
        })
        .run();

      svc.createPendingReview('vv-7f-2', 'job-7f-1', 'qc-7f-2');
      expect(svc.isPublishEligible('vv-7f-2').eligible).toBe(false);

      // Attempting to review v1 now throws StaleVideoVersionError
      expect(() =>
        svc.submitDecision({
          videoVersionId: 'vv-7f-1',
          action: 'APPROVE',
          reviewerId: 'editor-1',
        }),
      ).toThrow(/StaleVideoVersionError/);

      // Full history preserved
      expect(db.select().from(humanReviewRecords).all()).toHaveLength(2);
    } finally {
      sqlite.close();
    }
  });

  it('serves ReviewDashboardServer HTML and processes decision API', async () => {
    const { db, sqlite } = seedJobAndVideo(join(tempDir, 'server.sqlite'));
    const svc = new HumanReviewService(db, sqlite);
    svc.createPendingReview('vv-7f-1', 'job-7f-1', 'qc-7f-1');

    const server = new ReviewDashboardServer(
      db,
      sqlite,
      new Map([
        [
          'vv-7f-1',
          {
            hookTitleText: 'Điều ít ai nhận ra về Im lặng trong mối quan hệ?',
            coverImagePath: join(
              process.cwd(),
              'assets',
              'experiments',
              'phase7e-poc',
              'cover',
              'cover-preview.jpg',
            ),
          },
        ],
      ]),
    );

    const invoke = async (method: string, url: string, body?: unknown) => {
      const reqStream = new PassThrough();
      if (body !== undefined) {
        reqStream.end(JSON.stringify(body));
      } else {
        reqStream.end();
      }
      const req = Object.assign(reqStream, { method, url }) as unknown as IncomingMessage;
      const chunks: Buffer[] = [];
      let statusCode = 200;
      const res = {
        writeHead(code: number) {
          statusCode = code;
          return this;
        },
        end(chunk?: string | Buffer) {
          if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        },
      } as unknown as ServerResponse;

      await server.dispatch(req, res);
      return { statusCode, text: Buffer.concat(chunks).toString('utf-8') };
    };

    try {
      const htmlRes = await invoke('GET', '/review/vv-7f-1');
      expect(htmlRes.statusCode).toBe(200);
      expect(htmlRes.text).toContain('Vạn Góc Nhìn — Human Review');
      expect(htmlRes.text).toContain('Điều ít ai nhận ra về Im lặng trong mối quan hệ?');
      expect(htmlRes.text).toContain('QUALITY_PASS');

      // Save static HTML snapshot for screenshot capture
      await writeFile(
        join(process.cwd(), 'assets', 'experiments', 'phase7e-poc', 'review-dashboard-snapshot.html'),
        htmlRes.text,
        'utf-8',
      );

      const postRes = await invoke('POST', '/api/reviews/vv-7f-1/decision', {
        action: 'REJECT',
        reviewerId: 'editor-ui',
        reason: 'Cần chỉnh lại nhịp câu cuối',
      });
      expect(postRes.statusCode).toBe(200);
      const payload = JSON.parse(postRes.text) as { reviewStatus: string; publishEligible: boolean };
      expect(payload.reviewStatus).toBe('REJECTED');
      expect(payload.publishEligible).toBe(false);
    } finally {
      sqlite.close();
    }
  });
});
