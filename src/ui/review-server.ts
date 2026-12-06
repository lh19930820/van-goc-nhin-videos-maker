import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { AppDatabase, SqliteClient } from '../db/client.js';
import { HumanReviewService } from '../services/human-review-service.js';
import { renderReviewDashboardHtml, ReviewDashboardViewModel } from './review-dashboard.js';

export interface ReviewServerAssets {
  hookTitleText?: string;
  coverImagePath?: string;
  subtitlePath?: string;
}

export class ReviewDashboardServer {
  private readonly reviewSvc: HumanReviewService;
  private server: Server | null = null;

  constructor(
    db: AppDatabase,
    sqlite: SqliteClient,
    private readonly assetsByVersion: Map<string, ReviewServerAssets> = new Map(),
  ) {
    this.reviewSvc = new HumanReviewService(db, sqlite);
  }

  private resolveCoverPath(videoOutputPath: string, overridePath?: string): string {
    if (overridePath) return overridePath;
    const videoDir = dirname(videoOutputPath);
    const candidates = [
      join(videoDir, '..', 'cover', 'cover-preview.jpg'),
      join(videoDir, '..', 'cover', 'cover.png'),
      join(videoDir, 'cover', 'cover-preview.jpg'),
      join(videoDir, 'cover', 'cover.png'),
    ];
    return candidates.find((p) => existsSync(p)) ?? candidates[0]!;
  }

  private readCoverVideoVersionId(coverPath: string): string | null {
    if (!coverPath || !existsSync(coverPath)) return null;
    const metaPath = join(dirname(coverPath), 'cover-metadata.json');
    if (!existsSync(metaPath)) return null;
    try {
      const parsed = JSON.parse(readFileSync(metaPath, 'utf-8')) as { videoVersionId?: unknown };
      return typeof parsed.videoVersionId === 'string' ? parsed.videoVersionId : null;
    } catch {
      return null;
    }
  }

  private buildViewModel(videoVersionId: string): ReviewDashboardViewModel | null {
    const pkg = this.reviewSvc.getReviewPackage(videoVersionId);
    if (!pkg) return null;

    const vv = pkg.videoVersion;
    const assets = this.assetsByVersion.get(videoVersionId) ?? {};
    const coverPath = this.resolveCoverPath(vv.outputPath, assets.coverImagePath);
    const hasCover = existsSync(coverPath);
    const coverVideoVersionId = this.readCoverVideoVersionId(coverPath);
    const srtPath = assets.subtitlePath ?? vv.outputPath.replace(/\.mp4$/i, '.srt');

    let qcStatus: ReviewDashboardViewModel['qcStatus'] = 'QUALITY_PASS';
    let qcWarnings: string[] = [];
    let loudnessLufs: number | null = null;
    let truePeakDbTp: number | null = null;

    if (pkg.qcReport) {
      const checks = JSON.parse(pkg.qcReport.checksJson) as {
        automatedQcStatus?: ReviewDashboardViewModel['qcStatus'];
        issues?: Array<{ message: string }>;
        loudness?: { integratedLufs?: number | null; truePeakDbTp?: number | null };
      };
      qcStatus = checks.automatedQcStatus ?? 'QUALITY_PASS';
      qcWarnings = (checks.issues ?? []).map((i) => i.message);
      loudnessLufs = checks.loudness?.integratedLufs ?? null;
      truePeakDbTp = checks.loudness?.truePeakDbTp ?? null;
    }

    const subtitlePreview = existsSync(srtPath)
      ? readFileSync(srtPath, 'utf-8').slice(0, 1200)
      : 'Subtitle file not found';

    return {
      videoVersionId: vv.id,
      jobId: vv.jobId,
      assemblyVersion: vv.assemblyVersion,
      reviewStatus: pkg.review?.reviewStatus ?? 'PENDING_REVIEW',
      hookTitleText: assets.hookTitleText ?? pkg.scriptVersion?.title ?? '',
      scriptTitle: pkg.scriptVersion?.title ?? '',
      narrationText: pkg.scriptVersion?.narrationVi ?? '',
      subtitlePreview,
      durationS: vv.durationS,
      width: vv.width,
      height: vv.height,
      fps: vv.fps,
      codec: vv.codec,
      checksumSha256: vv.checksumSha256,
      qcStatus,
      qcWarnings,
      loudnessLufs,
      truePeakDbTp,
      hasCover,
      coverVideoVersionId,
      coverMatchesVideoVersion: hasCover && (coverVideoVersionId === null || coverVideoVersionId === vv.id),
      history: pkg.reviewHistory.map((h) => ({
        videoVersionId: h.videoVersionId,
        reviewStatus: h.reviewStatus,
        reviewerId: h.reviewerId,
        reviewedAt: h.reviewedAt,
        feedback: h.rejectionReason ?? h.regenerationFeedback ?? null,
      })),
    };
  }

  private async readJsonBody(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    for await (const c of req) {
      chunks.push(c as Buffer);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf-8'));
  }

  public async dispatch(req: IncomingMessage, res: ServerResponse): Promise<void> {
    await this.handleRequest(req, res);
  }

  private handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = (req.url ?? '/').split('?')[0]!;

    if (req.method === 'GET' && url.startsWith('/review/')) {
      const id = decodeURIComponent(url.slice('/review/'.length));
      const vm = this.buildViewModel(id);
      if (!vm) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('VideoVersion not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderReviewDashboardHtml(vm));
      return;
    }

    if (req.method === 'GET' && url.startsWith('/api/reviews/')) {
      const id = decodeURIComponent(url.slice('/api/reviews/'.length));
      const vm = this.buildViewModel(id);
      if (!vm) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'VideoVersion not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(vm));
      return;
    }

    if (req.method === 'POST' && url.startsWith('/api/reviews/') && url.endsWith('/decision')) {
      const id = decodeURIComponent(
        url.slice('/api/reviews/'.length, url.length - '/decision'.length),
      );
      try {
        const body = (await this.readJsonBody(req)) as Record<string, unknown>;
        const result = this.reviewSvc.submitDecision({
          videoVersionId: id,
          action: body['action'] as 'APPROVE' | 'REJECT' | 'REQUEST_REGENERATION',
          reviewerId: String(body['reviewerId'] ?? ''),
          reason: body['reason'] ? String(body['reason']) : undefined,
          idempotencyKey: body['idempotencyKey'] ? String(body['idempotencyKey']) : undefined,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
      return;
    }

    if (req.method === 'GET' && url.startsWith('/media/video/')) {
      const id = decodeURIComponent(url.slice('/media/video/'.length));
      const pkg = this.reviewSvc.getReviewPackage(id);
      if (!pkg || !existsSync(pkg.videoVersion.outputPath)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const st = statSync(pkg.videoVersion.outputPath);
      const rangeHeader = req.headers?.range;
      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
        if (match) {
          const start = match[1] ? Number(match[1]) : 0;
          const end = match[2] ? Math.min(Number(match[2]), st.size - 1) : st.size - 1;
          if (start >= 0 && start <= end && end < st.size) {
            res.writeHead(206, {
              'Content-Type': 'video/mp4',
              'Content-Range': `bytes ${start}-${end}/${st.size}`,
              'Accept-Ranges': 'bytes',
              'Content-Length': end - start + 1,
            });
            createReadStream(pkg.videoVersion.outputPath, { start, end }).pipe(res);
            return;
          }
        }
      }
      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Length': st.size,
        'Accept-Ranges': 'bytes',
      });
      createReadStream(pkg.videoVersion.outputPath).pipe(res);
      return;
    }

    if (req.method === 'GET' && url.startsWith('/media/cover/')) {
      const id = decodeURIComponent(url.slice('/media/cover/'.length));
      const pkg = this.reviewSvc.getReviewPackage(id);
      const assets = this.assetsByVersion.get(id) ?? {};
      const coverPath = pkg
        ? this.resolveCoverPath(pkg.videoVersion.outputPath, assets.coverImagePath)
        : (assets.coverImagePath ?? '');
      if (!coverPath || !existsSync(coverPath)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const st = statSync(coverPath);
      const mime = coverPath.endsWith('.png') ? 'image/png' : 'image/jpeg';
      res.writeHead(200, { 'Content-Type': mime, 'Content-Length': st.size });
      createReadStream(coverPath).pipe(res);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  };

  async start(port = 0): Promise<number> {
    this.server = createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    await new Promise<void>((resolve) => {
      this.server!.listen(port, '127.0.0.1', () => resolve());
    });
    const addr = this.server.address();
    return typeof addr === 'object' && addr ? addr.port : port;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve, reject) => {
      this.server!.close((err) => (err ? reject(err) : resolve()));
    });
    this.server = null;
  }
}
