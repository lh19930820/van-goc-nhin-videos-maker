import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { LOCKED_VGN_VOICE, VoiceId } from '../domain/audio-schemas.js';
import { ProviderError, TtsProvider } from '../ports/providers.js';
import { validateAudioFile } from './narration-service.js';

export const VOICE_PREVIEW_SAMPLE_TEXT =
  'Đôi khi, điều khiến chúng ta trưởng thành không phải là những gì đã nhận được, mà là những điều đã học cách buông bỏ.';

export interface VietnameseVoiceProfile {
  readonly voiceId: VoiceId;
  readonly name: string;
  readonly gender: 'Nam' | 'Nữ';
  readonly characteristics: string;
  readonly rate: string;
  readonly provider: 'edge-tts' | 'vieneu-tts-local';
  readonly language: 'vi-VN';
  readonly licenseStatus: 'INTERNAL_TEST' | 'APACHE_2_0';
  readonly licenseNote: string;
}

/**
 * Verified directly against live providers:
 * - `uvx edge-tts --list-voices` (vi-VN)
 * - `uv run --with vieneu` -> `Vieneu().list_preset_voices()` (VieNeu-TTS-v3-Turbo, Apache 2.0)
 * Do not add unverified or invented voice IDs.
 */
export const AVAILABLE_VIETNAMESE_VOICES: readonly VietnameseVoiceProfile[] = [
  {
    voiceId: 'vi-VN-NamMinhNeural',
    name: 'Nam Minh',
    gender: 'Nam',
    characteristics: 'Trầm ấm, truyền cảm (General · Friendly, Positive)',
    rate: LOCKED_VGN_VOICE.rate,
    provider: 'edge-tts',
    language: 'vi-VN',
    licenseStatus: 'INTERNAL_TEST',
    licenseNote: 'Edge TTS miễn phí — chưa xác minh quyền thương mại',
  },
  {
    voiceId: 'vi-VN-HoaiMyNeural',
    name: 'Hoài My',
    gender: 'Nữ',
    characteristics: 'Nhẹ nhàng, dịu dàng (General · Friendly, Positive)',
    rate: LOCKED_VGN_VOICE.rate,
    provider: 'edge-tts',
    language: 'vi-VN',
    licenseStatus: 'INTERNAL_TEST',
    licenseNote: 'Edge TTS miễn phí — chưa xác minh quyền thương mại',
  },
  {
    voiceId: 'vieneu:Thái Sơn',
    name: 'Thái Sơn (Miền Nam)',
    gender: 'Nam',
    characteristics: 'Trầm ấm, giàu cảm xúc, phù hợp kể chuyện (Local VieNeu-TTS)',
    rate: LOCKED_VGN_VOICE.rate,
    provider: 'vieneu-tts-local',
    language: 'vi-VN',
    licenseStatus: 'APACHE_2_0',
    licenseNote: 'VieNeu-TTS-v3-Turbo (Apache 2.0) — miễn phí, chạy local offline',
  },
  {
    voiceId: 'vieneu:Adam',
    name: 'Adam (Miền Nam)',
    gender: 'Nam',
    characteristics: 'Trẻ trung, tự nhiên, gần gũi (Local VieNeu-TTS)',
    rate: LOCKED_VGN_VOICE.rate,
    provider: 'vieneu-tts-local',
    language: 'vi-VN',
    licenseStatus: 'APACHE_2_0',
    licenseNote: 'VieNeu-TTS-v3-Turbo (Apache 2.0) — miễn phí, chạy local offline',
  },
] as const;

export interface VoicePreviewResult {
  readonly voice: VietnameseVoiceProfile;
  readonly filePath: string;
  readonly sampleText: string;
  readonly durationSeconds: number;
  readonly checksumSha256: string;
  readonly cacheHit: boolean;
}

export class VoicePreviewService {
  private readonly inFlight = new Map<string, Promise<VoicePreviewResult>>();

  constructor(
    private readonly ttsProvider: TtsProvider,
    private readonly cacheDir: string = join(process.cwd(), 'assets', 'voice-previews'),
  ) {}

  getVoices(): readonly VietnameseVoiceProfile[] {
    return AVAILABLE_VIETNAMESE_VOICES;
  }

  getSampleText(): string {
    return VOICE_PREVIEW_SAMPLE_TEXT;
  }

  getPreviewCacheKey(voiceId: string, rate: string, sampleText: string): string {
    return createHash('sha256')
      .update(JSON.stringify({ voiceId, rate, sampleText }), 'utf8')
      .digest('hex')
      .slice(0, 16);
  }

  getPreviewCachePath(voiceId: string, rate: string, sampleText: string): string {
    const key = this.getPreviewCacheKey(voiceId, rate, sampleText);
    const safePrefix = voiceId.replace(/[^a-zA-Z0-9_-]+/g, '_');
    return join(this.cacheDir, `${safePrefix}_${key}.mp3`);
  }

  async generateOrGetPreview(
    voiceId: string,
    options: { sampleText?: string; rate?: string } = {},
  ): Promise<VoicePreviewResult> {
    const voice = AVAILABLE_VIETNAMESE_VOICES.find((v) => v.voiceId === voiceId);
    if (!voice) {
      throw new Error(`Voice ID không hợp lệ hoặc chưa được xác minh: ${voiceId}`);
    }

    const sampleText = options.sampleText?.trim() || VOICE_PREVIEW_SAMPLE_TEXT;
    const rate = options.rate?.trim() || voice.rate;
    const cacheKey = this.getPreviewCacheKey(voice.voiceId, rate, sampleText);
    const filePath = this.getPreviewCachePath(voice.voiceId, rate, sampleText);

    mkdirSync(this.cacheDir, { recursive: true });

    if (existsSync(filePath)) {
      try {
        const validation = await validateAudioFile(filePath);
        return {
          voice,
          filePath,
          sampleText,
          durationSeconds: validation.durationSeconds,
          checksumSha256: validation.checksumSha256,
          cacheHit: true,
        };
      } catch {
        try {
          unlinkSync(filePath);
        } catch {
          // ignore cleanup error
        }
      }
    }

    const existingPromise = this.inFlight.get(cacheKey);
    if (existingPromise) {
      return await existingPromise;
    }

    const work = (async (): Promise<VoicePreviewResult> => {
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp.mp3`;
      try {
        const policy = { maxRetries: 2, timeoutMs: 45000, backoffMs: 1500 };
        let synth: { filePath: string; durationSeconds: number; checksum: string } | undefined;
        let lastErr: unknown;
        for (let attempt = 0; attempt <= policy.maxRetries; attempt++) {
          try {
            synth = await this.ttsProvider.synthesize({
              text: sampleText,
              voiceId: voice.voiceId,
              rate,
              outputPath: tmpPath,
              policy,
            });
            lastErr = undefined;
            break;
          } catch (err) {
            lastErr = err;
            if (existsSync(tmpPath)) {
              try {
                unlinkSync(tmpPath);
              } catch {
                // ignore
              }
            }
            const isRetryable = err instanceof ProviderError && err.category === 'RETRYABLE_TRANSIENT';
            if (!isRetryable || attempt === policy.maxRetries) throw err;
            await new Promise((r) => setTimeout(r, policy.backoffMs * (attempt + 1)));
          }
        }
        if (lastErr || !synth) throw lastErr;
        const validation = await validateAudioFile(synth.filePath, synth.checksum);
        if (existsSync(filePath)) {
          try {
            unlinkSync(filePath);
          } catch {
            // ignore
          }
        }
        renameSync(tmpPath, filePath);
        return {
          voice,
          filePath,
          sampleText,
          durationSeconds: validation.durationSeconds,
          checksumSha256: validation.checksumSha256,
          cacheHit: false,
        };
      } catch (err) {
        if (existsSync(tmpPath)) {
          try {
            unlinkSync(tmpPath);
          } catch {
            // ignore
          }
        }
        throw err;
      } finally {
        this.inFlight.delete(cacheKey);
      }
    })();

    this.inFlight.set(cacheKey, work);
    return await work;
  }
}

