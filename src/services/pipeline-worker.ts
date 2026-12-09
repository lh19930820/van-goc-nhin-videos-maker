import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import {
  CloudflareWorkersAiImageAdapter,
  GeminiNativeImageAdapter,
  OpenAiCompatibleImageAdapter,
} from '../adapters/image-provider.js';
import { OpenAiCompatibleLlmAdapter } from '../adapters/llm-provider.js';
import { FasterWhisperAlignmentAdapter } from '../adapters/speech-alignment-provider.js';
import { EdgeTtsAdapter } from '../adapters/tts-provider.js';
import { AppDatabase, SqliteClient } from '../db/client.js';
import { jobEventLogs, reelJobs } from '../db/schema.js';
import { MusicAssetMetadata, MusicMood } from '../domain/music-schemas.js';
import { ExecutionMode } from '../domain/pipeline-stages.js';
import { JobStatus } from '../domain/schemas.js';
import { assertJobTransition } from '../domain/state-machine.js';
import { JobService } from './job-service.js';
import { PipelineProviders, ProductionPipelineService } from './production-pipeline-service.js';

export function createDefaultProductionProviders(): PipelineProviders {
  const useCloudflare =
    process.env.IMAGE_PROVIDER === 'cloudflare' ||
    (process.env.IMAGE_MODEL ?? '').startsWith('@cf/') ||
    Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN);
  const useGeminiImage =
    !useCloudflare &&
    (process.env.IMAGE_PROVIDER === 'gemini' ||
      (process.env.IMAGE_MODEL ?? '').startsWith('gemini-') ||
      (process.env.IMAGE_BASE_URL ?? '').includes('generativelanguage.googleapis.com'));
  const imageAdapter = useCloudflare
    ? new CloudflareWorkersAiImageAdapter()
    : useGeminiImage
      ? new GeminiNativeImageAdapter()
      : new OpenAiCompatibleImageAdapter();

  return {
    llm: new OpenAiCompatibleLlmAdapter(),
    imageGen: imageAdapter,
    tts: new EdgeTtsAdapter(),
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
        providerName: 'edge-tts',
        tier: 'PRODUCTION',
        commercialLicensed: true,
        notes: 'Uses approved Vietnamese voices (vi-VN-NamMinhNeural / vi-VN-HoaiMyNeural)',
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
