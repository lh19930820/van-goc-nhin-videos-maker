import { and, asc, desc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { OpenAiCompatibleLlmAdapter } from '../adapters/llm-provider.js';
import { FasterWhisperAlignmentAdapter } from '../adapters/speech-alignment-provider.js';
import { RoutingTtsAdapter } from '../adapters/tts-provider.js';
import { AppDatabase, SqliteClient } from '../db/client.js';
import { fanpageConfigs, jobEventLogs, reelJobs, videoVersions } from '../db/schema.js';
import { PIPELINE_STAGE_ORDER } from '../domain/pipeline-stages.js';
import { MetaGraphReelsPublisher, MetaReelsPublisher } from '../adapters/meta-reels-publisher.js';
import { CaptionService } from '../services/caption-service.js';
import { HookTitleService } from '../services/hook-title-service.js';
import { HumanReviewService } from '../services/human-review-service.js';
import { JobService } from '../services/job-service.js';
import { PipelineWorker } from '../services/pipeline-worker.js';
import { PublishQueueService } from '../services/publish-queue-service.js';
import { PublishWorker } from '../services/publish-worker.js';
import { ScriptService } from '../services/script-service.js';
import { VideoIngestMode, VideoIngestService, buildSegmentsFromTranscript } from '../services/video-ingest-service.js';
import { VoicePreviewService } from '../services/voice-preview-service.js';
import { countVietnameseWords } from '../domain/script-schemas.js';
import { VoiceId, VoiceIdSchema } from '../domain/audio-schemas.js';
import { renderReviewDashboardHtml, ReviewDashboardViewModel } from './review-dashboard.js';
import { renderTopicInputPageHtml, TopicInputPageViewModel } from './topic-input-page.js';

export interface ReviewServerAssets {
  hookTitleText?: string;
  coverImagePath?: string;
  subtitlePath?: string;
}

function mapStageToVietnameseStep(stage: string): { stepNumber: number; label: string } {
  switch (stage) {
    case 'TOPIC_INPUT':
      return { stepNumber: 1, label: '1. Phân tích chủ đề' };
    case 'SCRIPT_GENERATION':
      return { stepNumber: 2, label: '2. Tạo kịch bản' };
    case 'SCRIPT_QUALITY_VALIDATION':
    case 'HOOK_TITLE_GENERATION':
      return { stepNumber: 3, label: '3. Editorial Review / QA' };
    case 'NARRATION_GENERATION':
    case 'SPEECH_ALIGNMENT':
    case 'ALIGNMENT_QUALITY_VALIDATION':
      return { stepNumber: 4, label: '4. Tạo giọng đọc' };
    case 'STORYBOARD_GENERATION':
    case 'VISUAL_ASSET_GENERATION':
    case 'CHARACTER_ANIMATION':
      return { stepNumber: 5, label: '5. Tạo hình ảnh' };
    case 'SUBTITLE_GENERATION':
    case 'SCENE_ASSEMBLY':
    case 'AUDIO_MIXING':
    case 'FINAL_RENDER':
      return { stepNumber: 6, label: '6. Dựng video' };
    case 'FINAL_QC':
    case 'COVER_GENERATION':
    case 'PENDING_REVIEW':
      return { stepNumber: 7, label: '7. Kiểm tra và hoàn tất' };
    default:
      return { stepNumber: 1, label: stage };
  }
}

export class ReviewDashboardServer {
  private readonly reviewSvc: HumanReviewService;
  private readonly jobSvc: JobService;
  private readonly publishQueueSvc: PublishQueueService;
  private readonly voicePreviewSvc: VoicePreviewService;
  private server: Server | null = null;

  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
    private readonly assetsByVersion: Map<string, ReviewServerAssets> = new Map(),
    private readonly pipelineWorker?: PipelineWorker,
    metaPublisher: MetaReelsPublisher = new MetaGraphReelsPublisher(),
    private readonly publishWorker?: PublishWorker,
    voicePreviewSvc?: VoicePreviewService,
  ) {
    this.reviewSvc = new HumanReviewService(db, sqlite);
    this.jobSvc = new JobService(db, sqlite);
    this.publishQueueSvc = new PublishQueueService(db, sqlite, metaPublisher);
    this.voicePreviewSvc =
      voicePreviewSvc ??
      new VoicePreviewService(
        typeof pipelineWorker?.getTtsProvider === 'function'
          ? pipelineWorker.getTtsProvider()
          : new RoutingTtsAdapter(),
      );
  }

  private buildTopicPageViewModel(): TopicInputPageViewModel {
    const fp = this.db.select().from(fanpageConfigs).limit(1).get();
    const jobs = this.db.select().from(reelJobs).orderBy(desc(reelJobs.createdAt)).limit(50).all();
    const summaries = jobs.map((j) => {
      const latestVv = this.db
        .select()
        .from(videoVersions)
        .where(and(eq(videoVersions.jobId, j.id), eq(videoVersions.audioStatus, 'INTEGRATED')))
        .orderBy(desc(videoVersions.assemblyVersion))
        .limit(1)
        .get();
      const pub = latestVv ? this.publishQueueSvc.getByVideoVersionId(latestVv.id) : null;
      return {
        id: j.id,
        topic: j.topic,
        status: j.status,
        currentStage: j.currentStage,
        errorMessage: j.errorMessage ?? null,
        createdAt: j.createdAt,
        latestVideoVersionId: latestVv?.id ?? null,
        publishStatus: pub?.status ?? null,
        publishScheduledAt: pub?.scheduledLocalDisplay ?? null,
        publishError: pub?.lastError ?? null,
      };
    });
    return {
      fanpageId: fp?.id ?? 'default',
      brandName: fp?.brandName ?? 'Vạn Góc Nhìn',
      slogan: fp?.slogan ?? 'Một thế giới, muôn cách nhìn.',
      jobs: summaries,
    };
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

    const publishItem = this.publishQueueSvc.getByVideoVersionId(vv.id);
    let reelCaption = publishItem?.caption ?? '';
    if (!reelCaption) {
      const outBase = this.pipelineWorker?.getOutputBaseDir() ?? join(process.cwd(), 'assets', 'jobs');
      const cpPaths = [
        join(dirname(dirname(vv.outputPath)), 'pipeline-checkpoint.json'),
        join(outBase, vv.jobId, 'pipeline-checkpoint.json'),
      ];
      for (const cpPath of cpPaths) {
        if (!existsSync(cpPath)) continue;
        try {
          const cp = JSON.parse(readFileSync(cpPath, 'utf-8')) as { captionText?: string };
          if (cp.captionText && cp.captionText.trim().length > 0) {
            reelCaption = cp.captionText.trim();
            break;
          }
        } catch {
          // ignore
        }
      }
      if (!reelCaption) {
        reelCaption = assets.hookTitleText ?? pkg.scriptVersion?.title ?? '';
      }
    }

    return {
      videoVersionId: vv.id,
      jobId: vv.jobId,
      assemblyVersion: vv.assemblyVersion,
      reviewStatus: pkg.review?.reviewStatus ?? 'PENDING_REVIEW',
      hookTitleText: assets.hookTitleText ?? pkg.scriptVersion?.title ?? '',
      scriptTitle: pkg.scriptVersion?.title ?? '',
      narrationText: pkg.scriptVersion?.narrationVi ?? '',
      subtitlePreview,
      reelCaption,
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
      publishItem,
      publishQueue: this.publishQueueSvc.listQueue(),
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

  private async readBinaryBody(req: IncomingMessage, maxBytes = 100 * 1024 * 1024): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const c of req) {
      const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
      total += buf.length;
      if (total > maxBytes) {
        throw new Error(`File quá lớn (tối đa ${Math.round(maxBytes / (1024 * 1024))}MB).`);
      }
      chunks.push(buf);
    }
    return Buffer.concat(chunks);
  }

  getVideoQueueStatus() {
    const runningJobs = this.db
      .select()
      .from(reelJobs)
      .where(eq(reelJobs.status, 'RUNNING'))
      .orderBy(asc(reelJobs.createdAt))
      .all();

    const pendingJobs = this.db
      .select()
      .from(reelJobs)
      .where(eq(reelJobs.status, 'PENDING'))
      .orderBy(asc(reelJobs.createdAt))
      .all()
      .filter((j) => j.lockedBy !== 'DRAFT_PREVIEW');

    const outBase = this.pipelineWorker?.getOutputBaseDir() ?? join(process.cwd(), 'assets', 'jobs');
    const totalStages = PIPELINE_STAGE_ORDER.length;

    const active = runningJobs[0] ?? null;
    let activeJob: {
      id: string;
      shortId: string;
      topic: string;
      status: 'PROCESSING';
      currentStage: string;
      stepNumber: number;
      stepLabel: string;
      progressPercent: number | null;
      subDetail: string | null;
      createdAt: string;
      updatedAt: string;
    } | null = null;

    if (active) {
      const stepInfo = mapStageToVietnameseStep(active.currentStage);
      let progressPercent: number | null = null;
      let subDetail: string | null = null;

      const cpPath = join(outBase, active.id, 'pipeline-checkpoint.json');
      if (existsSync(cpPath)) {
        try {
          const cp = JSON.parse(readFileSync(cpPath, 'utf-8')) as {
            completedStages?: string[];
            storyboard?: { scenes?: unknown[] };
          };
          const completedCount = Array.isArray(cp.completedStages) ? cp.completedStages.length : 0;
          let subFrac = 0;
          if (active.currentStage === 'VISUAL_ASSET_GENERATION' && Array.isArray(cp.storyboard?.scenes)) {
            const totalScenes = cp.storyboard.scenes.length;
            if (totalScenes > 0) {
              const imgEvents = this.db
                .select({ id: jobEventLogs.id })
                .from(jobEventLogs)
                .where(and(eq(jobEventLogs.jobId, active.id), eq(jobEventLogs.stage, 'IMAGE_GENERATION')))
                .all();
              const doneImgs = Math.min(totalScenes, imgEvents.length);
              subFrac = doneImgs / totalScenes;
              subDetail = `Ảnh ${doneImgs}/${totalScenes}`;
            }
          }
          if (completedCount > 0 || subFrac > 0) {
            progressPercent = Math.min(99, Math.round(((completedCount + subFrac) / totalStages) * 100));
          }
        } catch {
          // Ignore malformed checkpoint file
        }
      }

      activeJob = {
        id: active.id,
        shortId: active.id.slice(0, 6).toUpperCase(),
        topic: active.topic,
        status: 'PROCESSING',
        currentStage: active.currentStage,
        stepNumber: stepInfo.stepNumber,
        stepLabel: stepInfo.label,
        progressPercent,
        subDetail,
        createdAt: active.createdAt,
        updatedAt: active.updatedAt,
      };
    }

    const startPos = activeJob ? 2 : 1;
    const queuedJobs = pendingJobs.map((j, idx) => ({
      id: j.id,
      shortId: j.id.slice(0, 6).toUpperCase(),
      topic: j.topic,
      status: 'QUEUED' as const,
      queuePosition: startPos + idx,
      currentStage: j.currentStage,
      createdAt: j.createdAt,
    }));

    return {
      activeJob,
      queuedJobs,
      counts: {
        processing: activeJob ? 1 : 0,
        queued: queuedJobs.length,
        total: (activeJob ? 1 : 0) + queuedJobs.length,
      },
    };
  }

  public async dispatch(req: IncomingMessage, res: ServerResponse): Promise<void> {
    await this.handleRequest(req, res);
  }

  private handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = (req.url ?? '/').split('?')[0]!;

    if (req.method === 'GET' && url === '/api/voices') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          sampleText: this.voicePreviewSvc.getSampleText(),
          voices: this.voicePreviewSvc.getVoices(),
        }),
      );
      return;
    }

    if (req.method === 'GET' && url.startsWith('/api/voices/preview/')) {
      const voiceId = decodeURIComponent(url.slice('/api/voices/preview/'.length));
      try {
        const preview = await this.voicePreviewSvc.generateOrGetPreview(voiceId);
        const st = statSync(preview.filePath);
        res.writeHead(200, {
          'Content-Type': 'audio/mpeg',
          'Content-Length': st.size,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'public, max-age=86400',
          'X-Voice-Id': encodeURIComponent(preview.voice.voiceId),
          'X-Voice-Preview-Cache': preview.cacheHit ? 'HIT' : 'MISS',
          'X-Voice-Duration-S': preview.durationSeconds.toFixed(2),
        });
        createReadStream(preview.filePath).pipe(res);
      } catch (err) {
        const msg = (err as Error).message;
        const status = /không hợp lệ|chưa được xác minh/i.test(msg) ? 400 : 500;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: msg }));
      }
      return;
    }

    if (req.method === 'GET' && url === '/api/publish/queue') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ queue: this.publishQueueSvc.listQueue() }));
      return;
    }

    if (req.method === 'POST' && url === '/api/publish/schedule') {
      try {
        const body = (await this.readJsonBody(req)) as Record<string, unknown>;
        const videoVersionId = typeof body['videoVersionId'] === 'string' ? body['videoVersionId'].trim() : '';
        if (!videoVersionId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'videoVersionId is required' }));
          return;
        }
        const caption = typeof body['caption'] === 'string' ? body['caption'] : undefined;
        const retryFailed = body['retryFailed'] === true;
        const result = this.publishQueueSvc.schedulePublish({ videoVersionId, caption, retryFailed });
        void this.publishWorker?.processDueJobs();
        res.writeHead(result.deduplicated ? 200 : 201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
      return;
    }

    if (req.method === 'POST' && url.startsWith('/api/publish/') && url.endsWith('/cancel')) {
      const queueId = decodeURIComponent(url.slice('/api/publish/'.length, url.length - '/cancel'.length));
      try {
        const item = this.publishQueueSvc.cancelPublish(queueId);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ item }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
      return;
    }

    if (req.method === 'GET' && url === '/') {
      const vm = this.buildTopicPageViewModel();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderTopicInputPageHtml(vm));
      return;
    }

    if (req.method === 'GET' && url === '/api/jobs') {
      const vm = this.buildTopicPageViewModel();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jobs: vm.jobs }));
      return;
    }

    if (req.method === 'POST' && url === '/api/drafts') {
      try {
        const body = (await this.readJsonBody(req)) as Record<string, unknown>;
        const rawTopic = typeof body['topic'] === 'string' ? body['topic'].trim() : '';
        if (rawTopic.length < 3) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Vui lòng nhập chủ đề (tối thiểu 3 ký tự).' }));
          return;
        }
        const fp =
          (typeof body['fanpageId'] === 'string'
            ? this.db.select().from(fanpageConfigs).where(eq(fanpageConfigs.id, body['fanpageId'])).get()
            : undefined) ?? this.db.select().from(fanpageConfigs).limit(1).get();
        if (!fp) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'No FanpageConfig registered in database.' }));
          return;
        }
        const parsedVoice = VoiceIdSchema.safeParse(body['voiceId']);
        const parsedFpVoice = VoiceIdSchema.safeParse(fp.voiceId);
        const voiceId: VoiceId = parsedVoice.success
          ? parsedVoice.data
          : parsedFpVoice.success
            ? parsedFpVoice.data
            : 'vi-VN-NamMinhNeural';

        const rawContext =
          typeof body['context'] === 'string' && body['context'].trim().length > 0
            ? body['context'].trim()
            : undefined;
        const created = this.jobSvc.createReelJob({
          fanpageId: fp.id,
          idempotencyKey: `draft-${randomUUID()}`,
          topic: rawTopic,
          ...(rawContext ? { context: rawContext } : {}),
          tone: 'thoughtful-empathetic',
          voiceId,
        });

        // Hold job in draft state until user clicks "Làm video"
        this.db
          .update(reelJobs)
          .set({ lockedBy: 'DRAFT_PREVIEW', currentStage: 'HOOK_TITLE_GENERATION' })
          .where(eq(reelJobs.id, created.job.id))
          .run();

        const llm = this.pipelineWorker?.getLlmProvider() ?? new OpenAiCompatibleLlmAdapter();
        const scriptSvc = new ScriptService(this.db, this.sqlite, llm);
        const hookSvc = new HookTitleService();
        const captionSvc = new CaptionService();
        const gen = await scriptSvc.generateScript(created.job.id, {
          topic: rawTopic,
          ...(rawContext ? { context: rawContext } : {}),
          tone: 'thoughtful-empathetic',
        });
        const hooks = await hookSvc.generateCoverAndVideoHooksWithLlm(
          {
            scriptVersionId: gen.scriptVersion.id,
            script: gen.content,
            preferredStyle: 'CURIOSITY',
          },
          llm,
        );
        const captionRes = await captionSvc.generateReelCaption(
          {
            script: gen.content,
            hookTitleText: hooks.inVideoHookTitle.text,
          },
          llm,
        );

        const outBase = this.pipelineWorker?.getOutputBaseDir() ?? join(process.cwd(), 'assets', 'jobs');
        const jobDir = join(outBase, created.job.id);
        mkdirSync(jobDir, { recursive: true });
        writeFileSync(
          join(jobDir, 'pipeline-checkpoint.json'),
          JSON.stringify(
            {
              jobId: created.job.id,
              completedStages: ['TOPIC_INPUT', 'SCRIPT_GENERATION'],
              stageDurationsMs: {},
              topicSnapshot: { topic: rawTopic, ...(rawContext ? { context: rawContext } : {}), tone: 'thoughtful-empathetic' },
              scriptVersionId: gen.scriptVersion.id,
              scriptContent: gen.content,
              coverHookTitle: hooks.coverHookTitle,
              hookTitle: hooks.inVideoHookTitle,
              captionText: captionRes.caption,
            },
            null,
            2,
          ),
          'utf-8',
        );

        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jobId: created.job.id,
            scriptVersionId: gen.scriptVersion.id,
            topic: rawTopic,
            voiceId,
            hookTitle: hooks.inVideoHookTitle.text,
            caption: captionRes.caption,
            script: gen.content,
          }),
        );
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
      return;
    }

    if (req.method === 'POST' && url === '/api/drafts/from-video') {
      try {
        const videoBytes = await this.readBinaryBody(req, 100 * 1024 * 1024);
        if (videoBytes.length < 1024) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Vui lòng chọn file video MP4 hợp lệ.' }));
          return;
        }
        const rawFileName =
          typeof req.headers['x-file-name'] === 'string'
            ? decodeURIComponent(req.headers['x-file-name']).trim()
            : 'uploaded-video.mp4';
        const mode: VideoIngestMode =
          req.headers['x-video-mode'] === 'KEEP_TRANSCRIPT' ? 'KEEP_TRANSCRIPT' : 'REWRITE_ORIGINAL';
        const rawContext =
          typeof req.headers['x-topic-context'] === 'string'
            ? decodeURIComponent(req.headers['x-topic-context']).trim() || undefined
            : undefined;
        const fp = this.db.select().from(fanpageConfigs).limit(1).get();
        if (!fp) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'No FanpageConfig registered in database.' }));
          return;
        }
        const rawVoice = typeof req.headers['x-voice-id'] === 'string' ? decodeURIComponent(req.headers['x-voice-id']) : '';
        const parsedVoice = VoiceIdSchema.safeParse(rawVoice);
        const parsedFpVoice = VoiceIdSchema.safeParse(fp.voiceId);
        const voiceId: VoiceId = parsedVoice.success
          ? parsedVoice.data
          : parsedFpVoice.success
            ? parsedFpVoice.data
            : 'vi-VN-NamMinhNeural';

        const baseNameHint = rawFileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        const initialTopic =
          baseNameHint.length >= 3 ? `Video tham khảo: ${baseNameHint.slice(0, 80)}` : 'Video tải lên';

        const created = this.jobSvc.createReelJob({
          fanpageId: fp.id,
          idempotencyKey: `draft-video-${randomUUID()}`,
          topic: initialTopic,
          ...(rawContext ? { context: rawContext } : {}),
          tone: 'thoughtful-empathetic',
          voiceId,
        });

        this.db
          .update(reelJobs)
          .set({ lockedBy: 'DRAFT_PREVIEW', currentStage: 'HOOK_TITLE_GENERATION' })
          .where(eq(reelJobs.id, created.job.id))
          .run();

        const outBase = this.pipelineWorker?.getOutputBaseDir() ?? join(process.cwd(), 'assets', 'jobs');
        const jobDir = join(outBase, created.job.id);
        mkdirSync(jobDir, { recursive: true });
        const videoPath = join(jobDir, 'uploaded-source.mp4');
        const wavPath = join(jobDir, 'uploaded-source.wav');
        writeFileSync(videoPath, videoBytes);

        const alignmentProvider =
          this.pipelineWorker?.getSpeechAlignmentProvider() ?? new FasterWhisperAlignmentAdapter();
        const llm = this.pipelineWorker?.getLlmProvider() ?? new OpenAiCompatibleLlmAdapter();
        const ingestSvc = new VideoIngestService();
        const scriptSvc = new ScriptService(this.db, this.sqlite, llm);
        const hookSvc = new HookTitleService();
        const captionSvc = new CaptionService();

        try {
          const transcribed = await ingestSvc.extractAudioAndTranscribe(
            videoPath,
            wavPath,
            alignmentProvider,
            fp.brandName,
            llm,
          );
          const topicFromTranscript = transcribed.segments[0]?.text.slice(0, 90) || initialTopic;
          const gen =
            mode === 'KEEP_TRANSCRIPT'
              ? await (async () => {
                  const content = await ingestSvc.buildVerbatimScriptContent({
                    topicHint: topicFromTranscript,
                    transcribed,
                    llmProvider: llm,
                  });
                  return scriptSvc.saveDraftScriptContent(created.job.id, content);
                })()
              : await scriptSvc.generateScript(created.job.id, {
                  topic: topicFromTranscript,
                  ...(rawContext ? { context: rawContext } : {}),
                  tone: 'thoughtful-empathetic',
                  additionalInstructions: `Tài liệu tham khảo từ video upload (chỉ lấy ý tưởng và góc nhìn cốt lõi, TUYỆT ĐỐI viết lại thành kịch bản gốc mới, không sao chép câu chữ):\n${transcribed.fullTranscript}`,
                });

          // Keep reelJobs.topic and configSnapshotJson.topicSnapshot.topic in sync with refined topic
          const updatedConfigSnapshot = (() => {
            try {
              const snap = JSON.parse(created.job.configSnapshotJson) as Record<string, unknown>;
              const ts =
                snap['topicSnapshot'] && typeof snap['topicSnapshot'] === 'object'
                  ? (snap['topicSnapshot'] as Record<string, unknown>)
                  : {};
              return JSON.stringify({
                ...snap,
                topicSnapshot: { ...ts, topic: gen.content.topic },
              });
            } catch {
              return created.job.configSnapshotJson;
            }
          })();
          this.db
            .update(reelJobs)
            .set({
              topic: gen.content.topic,
              configSnapshotJson: updatedConfigSnapshot,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(reelJobs.id, created.job.id))
            .run();

          const hooks = await hookSvc.generateCoverAndVideoHooksWithLlm(
            {
              scriptVersionId: gen.scriptVersion.id,
              script: gen.content,
              preferredStyle: 'CURIOSITY',
            },
            llm,
          );
          const captionRes = await captionSvc.generateReelCaption(
            {
              script: gen.content,
              hookTitleText: hooks.inVideoHookTitle.text,
            },
            llm,
          );

          writeFileSync(
            join(jobDir, 'pipeline-checkpoint.json'),
            JSON.stringify(
              {
                jobId: created.job.id,
                completedStages: ['TOPIC_INPUT', 'SCRIPT_GENERATION'],
                stageDurationsMs: {},
                topicSnapshot: {
                  topic: gen.content.topic,
                  ...(rawContext ? { context: rawContext } : {}),
                  tone: 'thoughtful-empathetic',
                },
                sourceVideoMode: mode,
                scriptVersionId: gen.scriptVersion.id,
                scriptContent: gen.content,
                coverHookTitle: hooks.coverHookTitle,
                hookTitle: hooks.inVideoHookTitle,
                captionText: captionRes.caption,
              },
              null,
              2,
            ),
            'utf-8',
          );

          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jobId: created.job.id,
              scriptVersionId: gen.scriptVersion.id,
              topic: gen.content.topic,
              voiceId,
              mode,
              transcript: transcribed.fullTranscript,
              hookTitle: hooks.inVideoHookTitle.text,
              caption: captionRes.caption,
              script: gen.content,
            }),
          );
        } catch (innerErr) {
          this.jobSvc.deleteJob(created.job.id);
          throw innerErr;
        }
      } catch (err) {
        const msg = (err as Error).message;
        const status = /quá lớn|không có luồng âm thanh|không nhận diện|hợp lệ/i.test(msg) ? 400 : 500;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: msg }));
      }
      return;
    }

    if (req.method === 'POST' && url.startsWith('/api/drafts/') && url.endsWith('/rewrite')) {
      const jobId = decodeURIComponent(url.slice('/api/drafts/'.length, url.length - '/rewrite'.length));
      try {
        const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get();
        if (!job) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Job not found' }));
          return;
        }
        const body = (await this.readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
        const feedback = typeof body['feedback'] === 'string' ? body['feedback'].trim() : undefined;

        const llm = this.pipelineWorker?.getLlmProvider() ?? new OpenAiCompatibleLlmAdapter();
        const scriptSvc = new ScriptService(this.db, this.sqlite, llm);
        const hookSvc = new HookTitleService();
        const captionSvc = new CaptionService();
        const snap = this.jobSvc.getTopicSnapshot(jobId);
        const context =
          typeof body['context'] === 'string' && body['context'].trim().length > 0
            ? body['context'].trim()
            : snap.context;
        const gen = await scriptSvc.generateScript(jobId, {
          topic: job.topic,
          ...(context ? { context } : {}),
          tone: 'thoughtful-empathetic',
          additionalInstructions:
            feedback || 'Viết một góc nhìn hoặc cách mở đầu mới cuốn hút và giàu cảm xúc hơn bản trước.',
        });
        const hooks = await hookSvc.generateCoverAndVideoHooksWithLlm(
          {
            scriptVersionId: gen.scriptVersion.id,
            script: gen.content,
            preferredStyle: 'CURIOSITY',
          },
          llm,
        );
        const captionRes = await captionSvc.generateReelCaption(
          {
            script: gen.content,
            hookTitleText: hooks.inVideoHookTitle.text,
          },
          llm,
        );

        const outBase = this.pipelineWorker?.getOutputBaseDir() ?? join(process.cwd(), 'assets', 'jobs');
        const jobDir = join(outBase, jobId);
        mkdirSync(jobDir, { recursive: true });
        writeFileSync(
          join(jobDir, 'pipeline-checkpoint.json'),
          JSON.stringify(
            {
              jobId,
              completedStages: ['TOPIC_INPUT', 'SCRIPT_GENERATION'],
              stageDurationsMs: {},
              topicSnapshot: { topic: job.topic, tone: 'thoughtful-empathetic' },
              scriptVersionId: gen.scriptVersion.id,
              scriptContent: gen.content,
              coverHookTitle: hooks.coverHookTitle,
              hookTitle: hooks.inVideoHookTitle,
              captionText: captionRes.caption,
            },
            null,
            2,
          ),
          'utf-8',
        );

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jobId,
            scriptVersionId: gen.scriptVersion.id,
            topic: job.topic,
            hookTitle: hooks.inVideoHookTitle.text,
            caption: captionRes.caption,
            script: gen.content,
          }),
        );
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
      return;
    }

    if (req.method === 'POST' && url.startsWith('/api/drafts/') && url.endsWith('/produce')) {
      const jobId = decodeURIComponent(url.slice('/api/drafts/'.length, url.length - '/produce'.length));
      try {
        const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get();
        if (!job) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Job not found' }));
          return;
        }
        const body = (await this.readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
        const hookTitleOverride =
          typeof body['hookTitleText'] === 'string' && body['hookTitleText'].trim().length >= 3
            ? body['hookTitleText'].trim()
            : undefined;
        const captionOverride =
          typeof body['captionText'] === 'string' && body['captionText'].trim().length >= 3
            ? body['captionText'].trim()
            : undefined;

        const outBase = this.pipelineWorker?.getOutputBaseDir() ?? join(process.cwd(), 'assets', 'jobs');
        const cpPath = join(outBase, jobId, 'pipeline-checkpoint.json');
        if (existsSync(cpPath)) {
          const cp = JSON.parse(readFileSync(cpPath, 'utf-8')) as {
            completedStages?: string[];
            scriptVersionId?: string;
            hookTitle?: Record<string, unknown>;
            captionText?: string;
          };
          if (cp.scriptVersionId) {
            const llm = this.pipelineWorker?.getLlmProvider() ?? new OpenAiCompatibleLlmAdapter();
            const scriptSvc = new ScriptService(this.db, this.sqlite, llm);
            scriptSvc.approveScriptVersion(cp.scriptVersionId);
          }
          if (hookTitleOverride && cp.hookTitle) {
            cp.hookTitle = {
              ...cp.hookTitle,
              text: hookTitleOverride,
              lineCount: hookTitleOverride.length > 19 ? 2 : 1,
              position: { x: 540, y: 450 },
            };
          }
          if (captionOverride) {
            cp.captionText = captionOverride;
          }
          cp.completedStages = [
            'TOPIC_INPUT',
            'SCRIPT_GENERATION',
            'SCRIPT_QUALITY_VALIDATION',
            'HOOK_TITLE_GENERATION',
          ];
          writeFileSync(cpPath, JSON.stringify(cp, null, 2), 'utf-8');
        }

        this.db
          .update(reelJobs)
          .set({ status: 'PENDING', lockedBy: null, updatedAt: new Date().toISOString() })
          .where(eq(reelJobs.id, jobId))
          .run();

        this.pipelineWorker?.trigger();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jobId, status: 'PENDING' }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
      return;
    }

    if (req.method === 'GET' && url === '/api/jobs/queue') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(this.getVideoQueueStatus()));
      return;
    }

    if (req.method === 'POST' && url.startsWith('/api/jobs/') && url.endsWith('/cancel')) {
      const jobId = decodeURIComponent(url.slice('/api/jobs/'.length, url.length - '/cancel'.length));
      try {
        const cancelled = this.jobSvc.cancelJob(jobId);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, cancelled }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
      return;
    }

    if (req.method === 'POST' && url === '/api/jobs') {
      try {
        const body = (await this.readJsonBody(req)) as Record<string, unknown>;
        const rawTopic = typeof body['topic'] === 'string' ? body['topic'].trim() : '';
        if (rawTopic.length < 3) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Topic is required and must be at least 3 characters.' }));
          return;
        }
        const fp =
          (typeof body['fanpageId'] === 'string'
            ? this.db.select().from(fanpageConfigs).where(eq(fanpageConfigs.id, body['fanpageId'])).get()
            : undefined) ?? this.db.select().from(fanpageConfigs).limit(1).get();
        if (!fp) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'No FanpageConfig registered in database.' }));
          return;
        }
        const created = this.jobSvc.createReelJob({
          fanpageId: fp.id,
          idempotencyKey:
            typeof body['idempotencyKey'] === 'string' && body['idempotencyKey'].length >= 4
              ? body['idempotencyKey']
              : `topic-${randomUUID()}`,
          topic: rawTopic,
          referenceMaterial: typeof body['referenceMaterial'] === 'string' ? body['referenceMaterial'] : undefined,
          targetDurationSeconds:
            typeof body['targetDurationSeconds'] === 'number' ? body['targetDurationSeconds'] : undefined,
          tone: typeof body['tone'] === 'string' ? body['tone'] : undefined,
          targetAudience: typeof body['targetAudience'] === 'string' ? body['targetAudience'] : undefined,
          preferredAngle: typeof body['preferredAngle'] === 'string' ? body['preferredAngle'] : undefined,
          voiceId: VoiceIdSchema.safeParse(body['voiceId']).success
            ? (body['voiceId'] as VoiceId)
            : undefined,
        });
        this.pipelineWorker?.trigger();
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(created));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
      return;
    }

    if (
      (req.method === 'DELETE' && url.startsWith('/api/jobs/') && url.split('/').length === 4) ||
      (req.method === 'POST' && url.startsWith('/api/jobs/') && url.endsWith('/delete'))
    ) {
      const rawId =
        req.method === 'DELETE'
          ? url.slice('/api/jobs/'.length)
          : url.slice('/api/jobs/'.length, url.length - '/delete'.length);
      const jobId = decodeURIComponent(rawId);
      try {
        const result = this.jobSvc.deleteJob(jobId);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, ...result }));
      } catch (err) {
        const msg = (err as Error).message;
        const status = /not found/i.test(msg) ? 404 : 400;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: msg }));
      }
      return;
    }

    if (req.method === 'POST' && url.startsWith('/api/jobs/') && url.endsWith('/retry')) {
      const jobId = decodeURIComponent(url.slice('/api/jobs/'.length, url.length - '/retry'.length));
      try {
        const retried = this.jobSvc.retryJob(jobId);
        this.pipelineWorker?.trigger();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ job: retried, topicSnapshot: this.jobSvc.getTopicSnapshot(jobId) }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
      return;
    }

    if (req.method === 'POST' && url.startsWith('/api/jobs/') && url.endsWith('/start')) {
      const jobId = decodeURIComponent(url.slice('/api/jobs/'.length, url.length - '/start'.length));
      try {
        const job = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get();
        if (!job) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `Job not found: ${jobId}` }));
          return;
        }
        if (job.status !== 'PENDING') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `Chỉ có thể Start lại job ở trạng thái PENDING (hiện tại: ${job.status})` }));
          return;
        }
        const outBase = this.pipelineWorker?.getOutputBaseDir() ?? join(process.cwd(), 'assets', 'jobs');
        const cpPath = join(outBase, jobId, 'pipeline-checkpoint.json');
        if (existsSync(cpPath)) {
          try {
            const existingCp = JSON.parse(readFileSync(cpPath, 'utf-8')) as Record<string, unknown>;
            if (existingCp['sourceVideoMode'] === 'KEEP_TRANSCRIPT') {
              writeFileSync(
                cpPath,
                JSON.stringify(
                  {
                    jobId,
                    completedStages: [
                      'TOPIC_INPUT',
                      'SCRIPT_GENERATION',
                      'SCRIPT_QUALITY_VALIDATION',
                      'HOOK_TITLE_GENERATION',
                    ],
                    stageDurationsMs: {},
                    topicSnapshot: existingCp['topicSnapshot'],
                    sourceVideoMode: 'KEEP_TRANSCRIPT',
                    scriptVersionId: existingCp['scriptVersionId'],
                    scriptContent: existingCp['scriptContent'],
                    coverHookTitle: existingCp['coverHookTitle'],
                    hookTitle: existingCp['hookTitle'],
                    captionText: existingCp['captionText'],
                  },
                  null,
                  2,
                ),
                'utf-8',
              );
            } else {
              unlinkSync(cpPath);
            }
          } catch {
            unlinkSync(cpPath);
          }
        }
        const now = new Date().toISOString();
        this.db
          .update(reelJobs)
          .set({
            currentStage: 'TOPIC_INPUT',
            lockedBy: null,
            heartbeatAt: null,
            errorMessage: null,
            updatedAt: now,
          })
          .where(eq(reelJobs.id, jobId))
          .run();
        const updated = this.db.select().from(reelJobs).where(eq(reelJobs.id, jobId)).get()!;
        this.pipelineWorker?.trigger();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, job: updated }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
      return;
    }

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

    if (req.method === 'POST' && url.startsWith('/api/reviews/') && url.endsWith('/remake')) {
      const id = decodeURIComponent(
        url.slice('/api/reviews/'.length, url.length - '/remake'.length),
      );
      try {
        const pkg = this.reviewSvc.getReviewPackage(id);
        if (!pkg) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'VideoVersion not found' }));
          return;
        }
        const body = (await this.readJsonBody(req)) as Record<string, unknown>;
        const hookTitleText = typeof body['hookTitleText'] === 'string' ? body['hookTitleText'].trim() : '';
        const narrationText = typeof body['narrationText'] === 'string' ? body['narrationText'].trim() : '';
        const captionText = typeof body['captionText'] === 'string' ? body['captionText'].trim() : '';
        if (hookTitleText.length < 2 || narrationText.length < 10) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Hook Title và Lời đọc không được để trống.' }));
          return;
        }

        const jobId = pkg.videoVersion.jobId;
        const outBase = this.pipelineWorker?.getOutputBaseDir() ?? join(process.cwd(), 'assets', 'jobs');
        const jobDir = join(outBase, jobId);
        mkdirSync(jobDir, { recursive: true });
        const cpPath = join(jobDir, 'pipeline-checkpoint.json');
        const cp: Record<string, unknown> = existsSync(cpPath)
          ? (JSON.parse(readFileSync(cpPath, 'utf-8')) as Record<string, unknown>)
          : { jobId, completedStages: [], stageDurationsMs: {} };

        const prevNarration = (pkg.scriptVersion?.narrationVi ?? '').replace(/\s+/g, ' ').trim();
        const nextNarration = narrationText.replace(/\s+/g, ' ').trim();
        const scriptChanged = prevNarration !== nextNarration;

        const baseHook =
          cp['hookTitle'] && typeof cp['hookTitle'] === 'object'
            ? (cp['hookTitle'] as Record<string, unknown>)
            : {
                style: 'CURIOSITY',
                animationPreset: 'fade_in_subtle',
                displayDurationS: 1.2,
                safeMarginPx: 64,
                fontSizePx: 54,
              };
        cp['hookTitle'] = {
          ...baseHook,
          text: hookTitleText,
          lineCount: hookTitleText.length > 19 ? 2 : 1,
          position: { x: 540, y: 450 },
        };
        const baseCover =
          cp['coverHookTitle'] && typeof cp['coverHookTitle'] === 'object'
            ? (cp['coverHookTitle'] as Record<string, unknown>)
            : { ...baseHook };
        cp['coverHookTitle'] = {
          ...baseCover,
          text: hookTitleText,
          lineCount: hookTitleText.length > 19 ? 2 : 1,
        };
        if (captionText) {
          cp['captionText'] = captionText;
        }

        if (scriptChanged) {
          const sentences = nextNarration
            .split(/(?<=[.!?…])\s+/)
            .map((s) => s.trim())
            .filter(Boolean);
          const rawSegs = (sentences.length > 0 ? sentences : [nextNarration]).map((s, idx) => {
            const words = Math.max(1, countVietnameseWords(s));
            const ms = Math.max(2000, Math.round((words / 4.2) * 1000));
            return { text: s, startMs: idx * 5000, endMs: idx * 5000 + ms };
          });
          const newSegments = buildSegmentsFromTranscript(rawSegs);
          const prevContent =
            pkg.scriptVersion?.contentJson
              ? (JSON.parse(pkg.scriptVersion.contentJson) as Record<string, unknown>)
              : {};
          const totalWords = Math.max(1, countVietnameseWords(nextNarration));
          const estDuration = Math.max(
            5,
            newSegments.reduce((a, s) => a + s.estimatedDurationSeconds, 0),
          );
          const updatedScriptContent = {
            ...prevContent,
            title: hookTitleText,
            topic: typeof prevContent['topic'] === 'string' ? prevContent['topic'] : (pkg.scriptVersion?.title ?? hookTitleText),
            coreMessage:
              typeof prevContent['coreMessage'] === 'string'
                ? prevContent['coreMessage']
                : newSegments[newSegments.length - 1]!.text,
            hook: newSegments[0]!.text,
            body:
              newSegments.length > 2
                ? newSegments.slice(1, -1).map((s) => s.text).join(' ')
                : nextNarration,
            ending: newSegments[newSegments.length - 1]!.text,
            estimatedDurationSeconds: estDuration,
            totalWordCount: totalWords,
            language: 'vi' as const,
            tone: typeof prevContent['tone'] === 'string' ? prevContent['tone'] : 'thoughtful-empathetic',
            segments: newSegments,
          };

          const llm = this.pipelineWorker?.getLlmProvider() ?? new OpenAiCompatibleLlmAdapter();
          const scriptSvc = new ScriptService(this.db, this.sqlite, llm);
          const saved = scriptSvc.saveDraftScriptContent(jobId, updatedScriptContent as never, {
            promptVersion: 'manual-review-edit-v1',
            providerName: 'human-editor',
          });
          scriptSvc.approveScriptVersion(saved.scriptVersion.id);
          cp['scriptVersionId'] = saved.scriptVersion.id;
          cp['scriptContent'] = saved.content;
          cp['completedStages'] = [
            'TOPIC_INPUT',
            'SCRIPT_GENERATION',
            'SCRIPT_QUALITY_VALIDATION',
            'HOOK_TITLE_GENERATION',
          ];
          delete cp['storyboard'];
          delete cp['sceneImages'];
          delete cp['narrationAudioAssetId'];
          delete cp['narrationPath'];
          delete cp['alignedSegments'];
          delete cp['subtitlePath'];
          delete cp['finalVideoPath'];
        } else {
          if (cp['scriptContent'] && typeof cp['scriptContent'] === 'object') {
            (cp['scriptContent'] as Record<string, unknown>)['title'] = hookTitleText;
          }
          cp['completedStages'] = [
            'TOPIC_INPUT',
            'SCRIPT_GENERATION',
            'SCRIPT_QUALITY_VALIDATION',
            'HOOK_TITLE_GENERATION',
            'STORYBOARD_GENERATION',
            'VISUAL_ASSET_GENERATION',
            'CHARACTER_ANIMATION',
            'NARRATION_GENERATION',
            'SPEECH_ALIGNMENT',
          ];
          delete cp['subtitlePath'];
          delete cp['finalVideoPath'];
        }

        writeFileSync(cpPath, JSON.stringify(cp, null, 2), 'utf-8');
        this.db
          .update(reelJobs)
          .set({
            status: 'PENDING',
            currentStage: 'HOOK_TITLE_GENERATION',
            lockedBy: null,
            heartbeatAt: null,
            errorMessage: null,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(reelJobs.id, jobId))
          .run();
        this.pipelineWorker?.trigger();

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, jobId, scriptChanged }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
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

    if (req.method === 'GET' && url.startsWith('/media/download/')) {
      const id = decodeURIComponent(url.slice('/media/download/'.length));
      const pkg = this.reviewSvc.getReviewPackage(id);
      if (!pkg || !existsSync(pkg.videoVersion.outputPath)) {
        res.writeHead(404);
        res.end('Video not found');
        return;
      }
      const st = statSync(pkg.videoVersion.outputPath);
      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Length': st.size,
        'Content-Disposition': `attachment; filename="van-goc-nhin-${id.slice(0, 8)}.mp4"`,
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
