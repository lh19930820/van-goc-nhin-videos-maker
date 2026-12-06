import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  fanpageConfigs,
  qcReports,
  reelJobs,
  scriptVersions,
  videoVersions,
} from '../src/db/schema.js';
import { HookTitleSchema } from '../src/domain/hook-title-schemas.js';
import { CoverGenerator } from '../src/engine/cover-generator.js';
import { HumanReviewService } from '../src/services/human-review-service.js';
import { ReviewDashboardServer } from '../src/ui/review-server.js';

function invokeServer(
  server: ReviewDashboardServer,
  method: string,
  url: string,
  headers: Record<string, string> = {},
): Promise<{ statusCode: number; headers: Record<string, string | number>; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const reqStream = new PassThrough();
    reqStream.end();
    const req = Object.assign(reqStream, { method, url, headers }) as unknown as IncomingMessage;
    const chunks: Buffer[] = [];
    let statusCode = 200;
    let resHeaders: Record<string, string | number> = {};

    const resStream = new PassThrough();
    resStream.on('data', (c: Buffer) => chunks.push(c));
    resStream.on('end', () =>
      resolve({ statusCode, headers: resHeaders, body: Buffer.concat(chunks) }),
    );
    resStream.on('error', reject);

    const origEnd = resStream.end.bind(resStream);
    const res = Object.assign(resStream, {
      writeHead(code: number, hdrs?: Record<string, string | number>) {
        statusCode = code;
        if (hdrs) resHeaders = hdrs;
        return this;
      },
      end(chunk?: string | Buffer) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        origEnd();
        return this;
      },
    }) as unknown as ServerResponse;

    void server.dispatch(req, res).catch(reject);
  });
}

describe('Cover Poster Preview Before Playback', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'vgn-cover-poster-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('auto-resolves cover-preview.jpg from <jobDir>/cover, sets <video poster>, matches videoVersionId, and supports Range requests', async () => {
    const jobDir = join(tempDir, 'job-poster-1');
    const finalDir = join(jobDir, 'final');
    const coverDir = join(jobDir, 'cover');
    mkdirSync(finalDir, { recursive: true });

    const mp4Path = join(finalDir, 'reel.mp4');
    const sampleMp4 = join(
      process.cwd(),
      'assets',
      'experiments',
      'phase7g-sync-fix',
      'job-sync-fix-v2.mp4',
    );
    const mp4Bytes = existsSync(sampleMp4)
      ? readFileSync(sampleMp4)
      : Buffer.from('00000018667479706d703432', 'hex');
    writeFileSync(mp4Path, mp4Bytes);

    const scene1Path = join(
      process.cwd(),
      'assets',
      'experiments',
      'visual-consistency-test',
      'scene-01.jpg',
    );
    expect(existsSync(scene1Path)).toBe(true);

    const hookTitle = HookTitleSchema.parse({
      text: 'Đừng im lặng khi con cần bạn',
      style: 'EMOTIONAL',
      displayDuration: 1.2,
      lineCount: 2,
      position: { x: 540, y: 420 },
      animationPreset: 'fade_in_subtle',
      reasoning: 'Short 6-word hook for cover and opening frame.',
      sourceScriptVersionId: 'sv-poster-1',
    });

    const coverGen = new CoverGenerator();
    const coverMeta = await coverGen.generate({
      videoVersionId: 'vv-poster-1',
      hookTitle,
      sceneImagePath: scene1Path,
      outputDir: coverDir,
      brandLabel: 'Vạn Góc Nhìn',
    });

    expect(coverMeta.videoVersionId).toBe('vv-poster-1');
    expect(existsSync(coverMeta.coverPreviewJpgPath)).toBe(true);

    const { db, sqlite } = createDatabase(join(tempDir, 'db.sqlite'));
    try {
      runMigrations(sqlite);
    const now = new Date().toISOString();

    db.insert(fanpageConfigs)
      .values({
        id: 'fp-poster-1',
        slug: 'van-goc-nhin',
        brandName: 'Vạn Góc Nhìn',
        slogan: 'Một thế giới, muôn cách nhìn.',
        characterReferencePath: 'official-character-reference.jpg',
        styleProfileJson: '{}',
        voiceProvider: 'edge-tts',
        voiceId: 'vi-VN-HoaiMyNeural',
        voiceRate: '0%',
        layoutConfigJson: '{}',
        musicPolicyJson: '{}',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(reelJobs)
      .values({
        id: 'job-poster-1',
        fanpageId: 'fp-poster-1',
        idempotencyKey: 'idem-poster-1',
        topic: 'Lắng nghe con',
        status: 'PENDING_APPROVAL',
        currentStage: 'PENDING_REVIEW',
        configSnapshotJson: '{}',
        finalVideoPath: mp4Path,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(scriptVersions)
      .values({
        id: 'sv-poster-1',
        jobId: 'job-poster-1',
        version: 1,
        title: 'Lắng nghe con',
        narrationVi: 'Đừng im lặng khi con cần bạn lắng nghe.',
        subtitleText: 'Đừng im lặng khi con cần bạn lắng nghe.',
        estimatedDurationS: 17.2,
        isApproved: true,
        createdAt: now,
      })
      .run();

    db.insert(videoVersions)
      .values({
        id: 'vv-poster-1',
        jobId: 'job-poster-1',
        scriptVersionId: 'sv-poster-1',
        storyboardVersionId: 'sb-poster-1',
        assemblyVersion: 1,
        timelineJson: '{}',
        outputPath: mp4Path,
        durationS: 17.2,
        width: 1080,
        height: 1920,
        fps: 30,
        codec: 'h264',
        pixelFormat: 'yuv420p',
        fileSizeBytes: mp4Bytes.length,
        checksumSha256: createHash('sha256').update(mp4Bytes).digest('hex'),
        inputHash: 'hash-poster-1',
        audioStatus: 'INTEGRATED',
        exportStatus: 'VALIDATED',
        createdAt: now,
      })
      .run();

    db.insert(qcReports)
      .values({
        id: 'qc-poster-1',
        jobId: 'job-poster-1',
        scriptVersionId: 'sv-poster-1',
        videoId: 'vv-poster-1',
        qcVersion: 'FINAL_RENDER_V1',
        overallStatus: 'PENDING_REVIEW',
        checksJson: JSON.stringify({
          automatedQcStatus: 'QUALITY_PASS',
          issues: [],
          loudness: { integratedLufs: -16.0, truePeakDbTp: -1.5 },
        }),
        createdAt: now,
      })
      .run();

    const reviewSvc = new HumanReviewService(db, sqlite);
    reviewSvc.createPendingReview('vv-poster-1', 'job-poster-1', 'qc-poster-1');

    // No manual coverImagePath override — must auto-resolve <jobDir>/cover/cover-preview.jpg
    const server = new ReviewDashboardServer(db, sqlite);

    const apiRes = await invokeServer(server, 'GET', '/api/reviews/vv-poster-1');
    expect(apiRes.statusCode).toBe(200);
    const vm = JSON.parse(apiRes.body.toString('utf-8')) as {
      hasCover: boolean;
      coverVideoVersionId: string | null;
      coverMatchesVideoVersion: boolean;
    };
    expect(vm.hasCover).toBe(true);
    expect(vm.coverVideoVersionId).toBe('vv-poster-1');
    expect(vm.coverMatchesVideoVersion).toBe(true);

    const htmlRes = await invokeServer(server, 'GET', '/review/vv-poster-1');
    expect(htmlRes.statusCode).toBe(200);
    const html = htmlRes.body.toString('utf-8');
    expect(html).toContain('poster="/media/cover/vv-poster-1"');
    expect(html).toContain('initPosterBehavior');

    const coverRes = await invokeServer(server, 'GET', '/media/cover/vv-poster-1');
    expect(coverRes.statusCode).toBe(200);
    expect(coverRes.headers['Content-Type']).toBe('image/jpeg');
    expect(coverRes.body.equals(readFileSync(coverMeta.coverPreviewJpgPath))).toBe(true);

    const rangeRes = await invokeServer(server, 'GET', '/media/video/vv-poster-1', {
      range: 'bytes=0-15',
    });
    expect(rangeRes.statusCode).toBe(206);
    expect(rangeRes.headers['Accept-Ranges']).toBe('bytes');
      expect(rangeRes.body.length).toBe(16);
    } finally {
      sqlite.close();
    }
  });
});
