import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import {
  CloudflareWorkersAiImageAdapter,
  FallbackImageProvider,
  GeminiNativeImageAdapter,
  OpenAiCompatibleImageAdapter,
  PollinationsImageAdapter,
} from '../adapters/image-provider.js';
import type { ImageGenerationProvider } from '../ports/providers.js';
import { OpenAiCompatibleLlmAdapter } from '../adapters/llm-provider.js';
import { FasterWhisperAlignmentAdapter } from '../adapters/speech-alignment-provider.js';
import { RoutingTtsAdapter } from '../adapters/tts-provider.js';
import { AppDatabase, SqliteClient } from '../db/client.js';
import { jobEventLogs, reelJobs } from '../db/schema.js';
import { MusicAssetMetadata, MusicMood } from '../domain/music-schemas.js';
import { ExecutionMode } from '../domain/pipeline-stages.js';
import { JobStatus } from '../domain/schemas.js';
import { assertJobTransition } from '../domain/state-machine.js';
import { JobService } from './job-service.js';
import { PipelineProviders, ProductionPipelineService } from './production-pipeline-service.js';

export function createDefaultProductionProviders(): PipelineProviders {
  const hasCloudflareCreds = Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN);
  const hasGeminiCreds = Boolean(process.env.GEMINI_API_KEY);
  const kiraBaseUrl =
    process.env.KIRA_IMAGE_BASE_URL ??
    ((process.env.IMAGE_BASE_URL ?? '').includes('kiraai.vn') ? process.env.IMAGE_BASE_URL : undefined);
  const kiraApiKey =
    process.env.KIRA_IMAGE_API_KEY ??
    (kiraBaseUrl ? process.env.IMAGE_API_KEY : undefined);
  const hasKiraCreds = Boolean(kiraBaseUrl && kiraApiKey);
  const rawImageModel = process.env.IMAGE_MODEL ?? '';
  const kiraModel =
    process.env.KIRA_IMAGE_MODEL ??
    (rawImageModel && !rawImageModel.startsWith('@cf/') ? rawImageModel : 'gemini-2.5-flash-image');

  const isKiraConfigured = hasKiraCreds;
  const useCloudflare =
    hasCloudflareCreds &&
    (process.env.IMAGE_PROVIDER === 'cloudflare' ||
      rawImageModel.startsWith('@cf/') ||
      !isKiraConfigured ||
      hasGeminiCreds);
  const useGeminiImage = !useCloudflare && hasGeminiCreds;

  const primaryImageAdapter: ImageGenerationProvider = useCloudflare
    ? new CloudflareWorkersAiImageAdapter()
    : useGeminiImage
      ? new GeminiNativeImageAdapter()
      : new OpenAiCompatibleImageAdapter({
          apiKey: kiraApiKey ?? process.env.IMAGE_API_KEY,
          baseUrl: kiraBaseUrl ?? process.env.IMAGE_BASE_URL,
          model: hasKiraCreds ? kiraModel : rawImageModel || undefined,
        });

  const fallbackAdapters: ImageGenerationProvider[] = [];
  if (!useCloudflare && hasCloudflareCreds) {
    fallbackAdapters.push(new CloudflareWorkersAiImageAdapter());
  }
  const cfBackupAccountId = process.env.CLOUDFLARE_BACKUP_ACCOUNT_ID?.trim();
  const cfBackupApiToken = process.env.CLOUDFLARE_BACKUP_API_TOKEN?.trim();
  if (
    cfBackupAccountId &&
    cfBackupApiToken &&
    cfBackupAccountId !== process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
  ) {
    fallbackAdapters.push(
      new CloudflareWorkersAiImageAdapter({
        accountId: cfBackupAccountId,
        apiToken: cfBackupApiToken,
        name: 'cloudflare-workers-ai-image-backup',
      }),
    );
  }
  if (!useGeminiImage && hasGeminiCreds) {
    fallbackAdapters.push(new GeminiNativeImageAdapter());
  }
  const pollinationsEnabled =
    process.env.POLLINATIONS_ENABLED !== 'false' && Boolean(process.env.POLLINATIONS_API_KEY);
  if (pollinationsEnabled) {
    fallbackAdapters.push(new PollinationsImageAdapter());
  }
  // Last-resort fallback: Kira AI (only called after free providers fail)
  if ((useCloudflare || useGeminiImage) && hasKiraCreds) {
    fallbackAdapters.push(
      new OpenAiCompatibleImageAdapter({
        apiKey: kiraApiKey,
        baseUrl: kiraBaseUrl,
        model: kiraModel,
      }),
    );
  } else if (
    (useCloudflare || useGeminiImage) &&
    process.env.IMAGE_API_KEY &&
    !rawImageModel.startsWith('@cf/')
  ) {
    fallbackAdapters.push(new OpenAiCompatibleImageAdapter());
  }

  const imageAdapter =
    fallbackAdapters.length > 0
      ? new FallbackImageProvider(primaryImageAdapter, fallbackAdapters)
      : primaryImageAdapter;
  console.log(`[image-providers] Active chain: ${imageAdapter.name}`);

  return {
    llm: new OpenAiCompatibleLlmAdapter(),
    imageGen: imageAdapter,
    tts: new RoutingTtsAdapter(),
    speechAlignment: new FasterWhisperAlignmentAdapter(),
    readiness: [
      {
        role: 'LLM',
        providerName: 'openai-compatible-llm',
        tier: 'PRODUCTION',
        commercialLicensed: true,
        notes: 'Requires LLM_API_KEY env var',
      },
      {
        role: 'IMAGE_GEN',
        providerName: imageAdapter.name,
        tier: 'PRODUCTION',
        commercialLicensed: true,
        notes: 'Requires IMAGE_API_KEY env var',
      },
      {
        role: 'TTS',
        providerName: 'multi-tts-router',
        tier: 'PRODUCTION',
        commercialLicensed: true,
        notes: 'Routes Edge TTS (vi-VN-NamMinhNeural / vi-VN-HoaiMyNeural) and local VieNeu-TTS (vieneu:Thái Sơn / vieneu:Adam, Apache 2.0)',
      },
      {
        role: 'SPEECH_ALIGNMENT',
        providerName: 'faster-whisper',
        tier: 'PRODUCTION',
        commercialLicensed: true,
        notes: 'Local faster-whisper alignment',
      },
    ],
  };
}

export interface PipelineWorkerOptions {
  workerId?: string;
  outputBaseDir: string;
  mode?: ExecutionMode;
  providers?: PipelineProviders;
  availableMusicTracks?: MusicAssetMetadata[];
  defaultMood?: MusicMood;
  pollIntervalMs?: number;
}

export class PipelineWorker {
  private readonly jobSvc: JobService;
  private readonly pipelineSvc: ProductionPipelineService;
  private readonly workerId: string;
  private readonly mode: ExecutionMode;
  private readonly outputBaseDir: string;
  private readonly llmProvider: PipelineProviders['llm'];
  private readonly ttsProvider: PipelineProviders['tts'];
  private readonly speechAlignmentProvider: PipelineProviders['speechAlignment'];
  private readonly availableMusicTracks: MusicAssetMetadata[];
  private readonly defaultMood: MusicMood;
  private readonly pollIntervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private draining = false;

  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
    options: PipelineWorkerOptions,
  ) {
    this.jobSvc = new JobService(db, sqlite);
    this.workerId = options.workerId ?? `worker-${randomUUID().slice(0, 8)}`;
    this.mode = options.mode ?? 'PRODUCTION';
    this.outputBaseDir = options.outputBaseDir;
    this.availableMusicTracks = options.availableMusicTracks ?? [];
    this.defaultMood = options.defaultMood ?? 'REFLECTIVE';
    this.pollIntervalMs = options.pollIntervalMs ?? 3000;
    const resolvedProviders = options.providers ?? createDefaultProductionProviders();
    this.llmProvider = resolvedProviders.llm;
    this.ttsProvider = resolvedProviders.tts;
    this.speechAlignmentProvider = resolvedProviders.speechAlignment;
    this.pipelineSvc = new ProductionPipelineService(
      db,
      sqlite,
      resolvedProviders,
    );
  }

  getOutputBaseDir(): string {
    return this.outputBaseDir;
  }

  getLlmProvider(): PipelineProviders['llm'] {
    return this.llmProvider;
  }

  getTtsProvider(): PipelineProviders['tts'] {
    return this.ttsProvider;
  }

  getSpeechAlignmentProvider(): PipelineProviders['speechAlignment'] {
    return this.speechAlignmentProvider;
  }

  start(): void {
    if (this.timer) return;
    this.trigger();
    this.timer = setInterval(() => {
      this.trigger();
    }, this.pollIntervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  trigger(): void {
    if (this.draining) return;
    void this.drainPendingJobs();
  }

  async drainPendingJobs(): Promise<number> {
    if (this.draining) return 0;
    this.draining = true;
    let processed = 0;

    try {
      const staleBefore = new Date(Date.now() - 90_000).toISOString();
      this.jobSvc.recoverStaleLocks(staleBefore);

      while (true) {
        const claimed = this.jobSvc.claimNextJob(this.workerId);
        if (!claimed) break;

        processed += 1;
        const snap = this.jobSvc.getTopicSnapshot(claimed.id);
        const jobOutputDir = join(this.outputBaseDir, claimed.id);

        const hbTimer = setInterval(() => {
          try {
            this.jobSvc.heartbeatJob(claimed.id, this.workerId, claimed.leaseGeneration);
          } catch {
            // ignore transient heartbeat failure
          }
        }, 15000);

        try {
          await this.pipelineSvc.runJob({
            jobId: claimed.id,
            workerId: this.workerId,
            leaseGeneration: claimed.leaseGeneration,
            topicInput: {
              topic: snap.topic,
              coreMessage: snap.coreMessage,
              context: snap.referenceMaterial ?? undefined,
              preferredAngle: snap.preferredAngle,
              targetAudience: snap.targetAudience,
              targetDurationSeconds: snap.targetDurationSeconds,
              tone: snap.tone,
            },
            mood: this.defaultMood,
            mode: this.mode,
            outputDir: jobOutputDir,
            availableMusicTracks: this.availableMusicTracks,
            voiceId: snap.voiceId,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const now = new Date().toISOString();
          const current = this.db.select().from(reelJobs).where(eq(reelJobs.id, claimed.id)).get();
          if (current && current.status !== 'FAILED' && current.status !== 'CANCELLED') {
            try {
              assertJobTransition(current.status as JobStatus, 'FAILED');
              this.db
                .update(reelJobs)
                .set({
                  status: 'FAILED',
                  lockedBy: null,
                  heartbeatAt: null,
                  errorMessage: message,
                  updatedAt: now,
                })
                .where(eq(reelJobs.id, claimed.id))
                .run();

              this.db
                .insert(jobEventLogs)
                .values({
                  id: `evt-fail-${randomUUID()}`,
                  jobId: claimed.id,
                  sceneIndex: null,
                  stage: current.currentStage,
                  level: 'ERROR',
                  message: `Pipeline execution failed: ${message}`,
                  createdAt: now,
                })
                .run();
            } catch {
              // Ignore if job transitioned concurrently
            }
          }
        } finally {
          clearInterval(hbTimer);
        }
      }
    } finally {
      this.draining = false;
    }

    return processed;
  }
}
