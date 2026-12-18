import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { and, eq } from 'drizzle-orm';
import type { AppDatabase, SqliteClient } from '../db/client.js';
import { audioAssets, jobEventLogs, scriptVersions } from '../db/schema.js';
import {
  LOCKED_VGN_VOICE,
  SpeechAlignmentResult,
  SpeechAlignmentResultSchema
} from '../domain/audio-schemas.js';
import { ScriptContentSchema } from '../domain/script-schemas.js';
import { ProviderError, RetryPolicy, SpeechAlignmentProvider, TtsProvider } from '../ports/providers.js';

const execFileAsync = promisify(execFile);

export interface AudioValidationInfo {
  readonly filePath: string;
  readonly format: string;
  readonly fileSizeBytes: number;
  readonly durationSeconds: number;
  readonly sampleRate: number;
  readonly channels: number;
  readonly checksumSha256: string;
}

export async function validateAudioFile(
  filePath: string,
  expectedChecksum?: string
): Promise<AudioValidationInfo> {
  if (!existsSync(filePath)) {
    throw new ProviderError('VALIDATION_ERROR', 'audio-validator', `Audio file does not exist: ${filePath}`);
  }
  const st = statSync(filePath);
  if (st.size <= 0) {
    throw new ProviderError('VALIDATION_ERROR', 'audio-validator', `Audio file is empty (0 bytes): ${filePath}`);
  }

  const checksumSha256 = createHash('sha256').update(readFileSync(filePath)).digest('hex');
  if (expectedChecksum && checksumSha256 !== expectedChecksum) {
    throw new ProviderError(
      'VALIDATION_ERROR',
      'audio-validator',
      `Audio checksum mismatch: expected ${expectedChecksum}, got ${checksumSha256}`
    );
  }

  let probeJson: {
    format?: { format_name?: string; duration?: string };
    streams?: Array<{ codec_type?: string; codec_name?: string; sample_rate?: string; channels?: number }>;
  };
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath
    ]);
    probeJson = JSON.parse(stdout);
  } catch (err) {
    throw new ProviderError('VALIDATION_ERROR', 'audio-validator', `ffprobe failed on ${filePath}`, err);
  }

  const audioStream = probeJson.streams?.find((s) => s.codec_type === 'audio');
  const durationSeconds = Number(probeJson.format?.duration ?? 0);
  const sampleRate = Number(audioStream?.sample_rate ?? 0);
  const channels = Number(audioStream?.channels ?? 0);

  if (!audioStream || !Number.isFinite(durationSeconds) || durationSeconds <= 0 || sampleRate <= 0 || channels <= 0) {
    throw new ProviderError('VALIDATION_ERROR', 'audio-validator', `Invalid audio stream or 0 duration: ${filePath}`);
  }

  try {
    await execFileAsync('ffmpeg', ['-v', 'error', '-i', filePath, '-f', 'null', '-']);
  } catch (err) {
    throw new ProviderError('VALIDATION_ERROR', 'audio-validator', `Audio decode check failed: ${filePath}`, err);
  }

  return {
    filePath,
    format: probeJson.format?.format_name ?? 'unknown',
    fileSizeBytes: st.size,
    durationSeconds,
    sampleRate,
    channels,
    checksumSha256
  };
}

export class NarrationService {
  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
    private readonly ttsProvider: TtsProvider
  ) {}

  async generateNarration(
    jobId: string,
    scriptVersionId: string,
    options: {
      outputDir?: string;
      voiceId?: string;
      rate?: string;
      retryPolicy?: RetryPolicy;
    } = {}
  ): Promise<{
    audioAsset: typeof audioAssets.$inferSelect;
    validation: AudioValidationInfo;
    deduplicated: boolean;
  }> {
    const sv = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, scriptVersionId)).get();
    if (!sv) throw new Error(`ScriptVersion not found: ${scriptVersionId}`);
    if (sv.jobId !== jobId) {
      throw new Error(`ScriptVersion ${scriptVersionId} does not belong to Job ${jobId}`);
    }
    if (sv.status !== 'APPROVED') {
      throw new Error(`ScriptVersion ${scriptVersionId} must be APPROVED before TTS (current: ${sv.status})`);
    }

    const existing = this.db
      .select()
      .from(audioAssets)
      .where(and(eq(audioAssets.scriptVersionId, scriptVersionId), eq(audioAssets.type, 'VOICE')))
      .get();

    if (existing) {
      const validation = await validateAudioFile(existing.filePath, existing.fileChecksum);
      return { audioAsset: existing, validation, deduplicated: true };
    }

    const voiceId = options.voiceId ?? LOCKED_VGN_VOICE.voiceId;
    const rate = options.rate ?? LOCKED_VGN_VOICE.rate;
    const outputDir = options.outputDir ?? join('data', 'audio', jobId);
    mkdirSync(outputDir, { recursive: true });
    const safeVoiceId = voiceId.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const outputPath = join(outputDir, `${scriptVersionId}_v${sv.version}_${safeVoiceId}.mp3`);
    if (existsSync(outputPath)) {
      unlinkSync(outputPath);
    }

    const defaultBackoffScheduleMs = [3000, 6000, 10000, 15000, 20000, 25000];
    const policy: RetryPolicy = options.retryPolicy ?? { maxRetries: 6, timeoutMs: 60000, backoffMs: 3000 };
    let synthRes: { filePath: string; durationSeconds: number; checksum: string } | undefined;
    let lastErr: unknown;
    for (let attempt = 0; attempt <= policy.maxRetries; attempt++) {
      try {
        synthRes = await this.ttsProvider.synthesize({
          text: sv.narrationVi,
          voiceId,
          rate,
          outputPath,
          policy
        });
        lastErr = undefined;
        break;
      } catch (err) {
        lastErr = err;
        const isRetryable = err instanceof ProviderError && err.category === 'RETRYABLE_TRANSIENT';
        if (!isRetryable || attempt === policy.maxRetries) throw err;
        const delayMs = options.retryPolicy
          ? policy.backoffMs * (attempt + 1)
          : (defaultBackoffScheduleMs[attempt] ?? 25000);
        if (delayMs > 0) {
          console.warn(
            `[narration] ${voiceId} transient TTS failure (attempt ${attempt + 1}/${policy.maxRetries + 1}); retrying in ${Math.round(delayMs / 1000)}s`,
          );
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }
    }
    if (lastErr || !synthRes) throw lastErr;

    const validation = await validateAudioFile(synthRes.filePath, synthRes.checksum);
    const id = randomUUID();
    const now = new Date().toISOString();

    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .insert(audioAssets)
        .values({
          id,
          jobId,
          scriptVersionId,
          type: 'VOICE',
          provider: this.ttsProvider.name,
          voiceId,
          rate,
          filePath: validation.filePath,
          fileChecksum: validation.checksumSha256,
          durationS: validation.durationSeconds,
          licenseMetadataJson: JSON.stringify({
            licenseStatus: LOCKED_VGN_VOICE.licenseStatus,
            format: validation.format,
            fileSizeBytes: validation.fileSizeBytes,
            sampleRate: validation.sampleRate,
            channels: validation.channels
          }),
          createdAt: now
        })
        .run();

      this.db
        .insert(jobEventLogs)
        .values({
          id: randomUUID(),
          jobId,
          sceneIndex: null,
          stage: 'VOICE_GENERATION',
          level: 'INFO',
          message: `Generated VOICE audio ${id} (${validation.durationSeconds.toFixed(2)}s, ${voiceId})`,
          createdAt: now
        })
        .run();

      const created = this.db.select().from(audioAssets).where(eq(audioAssets.id, id)).get()!;
      this.sqlite.exec('COMMIT');
      return { audioAsset: created, validation, deduplicated: false };
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  async alignNarration(
    audioAssetId: string,
    scriptVersionId: string,
    alignmentProvider: SpeechAlignmentProvider
  ): Promise<SpeechAlignmentResult> {
    const audio = this.db.select().from(audioAssets).where(eq(audioAssets.id, audioAssetId)).get();
    if (!audio) throw new Error(`AudioAsset not found: ${audioAssetId}`);
    if (audio.scriptVersionId !== scriptVersionId) {
      throw new Error(`AudioAsset ${audioAssetId} does not belong to ScriptVersion ${scriptVersionId}`);
    }

    const sv = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, scriptVersionId)).get();
    if (!sv || !sv.contentJson) throw new Error(`ScriptVersion ${scriptVersionId} missing contentJson`);
    const script = ScriptContentSchema.parse(JSON.parse(sv.contentJson));

    const rawSegments = await alignmentProvider.align({
      audioPath: audio.filePath,
      expectedText: sv.narrationVi
    });

    if (rawSegments.length !== script.segments.length) {
      throw new ProviderError(
        'VALIDATION_ERROR',
        alignmentProvider.name,
        `Alignment segment count (${rawSegments.length}) does not match script segments (${script.segments.length})`
      );
    }

    const result: SpeechAlignmentResult = SpeechAlignmentResultSchema.parse({
      audioAssetId,
      scriptVersionId,
      alignmentProvider: alignmentProvider.name,
      modelVersion: 'default',
      alignmentLevel: alignmentProvider.capabilities.supportsWordTimestamps ? 'WORD_LEVEL' : 'SEGMENT_LEVEL',
      segments: rawSegments.map((seg, idx) => ({
        segmentIndex: idx,
        text: seg.text,
        startTime: seg.startMs / 1000,
        endTime: seg.endMs / 1000
      }))
    });

    for (const seg of result.segments) {
      if (seg.endTime > audio.durationS + 0.05) {
        throw new ProviderError(
          'VALIDATION_ERROR',
          alignmentProvider.name,
          `Aligned segment ${seg.segmentIndex} endTime (${seg.endTime}s) exceeds audio duration (${audio.durationS}s)`
        );
      }
    }

    return result;
  }
}
