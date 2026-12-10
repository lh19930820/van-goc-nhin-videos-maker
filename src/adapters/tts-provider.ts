import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { promisify } from 'node:util';
import { TtsRequestSchema } from '../domain/audio-schemas.js';
import { ProviderCapabilities, ProviderError, RetryPolicy, TtsProvider } from '../ports/providers.js';

const execFileAsync = promisify(execFile);

export class EdgeTtsAdapter implements TtsProvider {
  readonly name = 'edge-tts';
  readonly capabilities: ProviderCapabilities = {};

  async synthesize(input: {
    text: string;
    voiceId: string;
    rate: string;
    outputPath: string;
    policy?: RetryPolicy;
  }): Promise<{ filePath: string; durationSeconds: number; checksum: string }> {
    const req = TtsRequestSchema.parse({
      text: input.text,
      voiceId: input.voiceId,
      rate: input.rate,
      language: 'vi-VN'
    });

    const timeoutMs = Math.max(input.policy?.timeoutMs ?? 60000, 45000);
    try {
      const args = ['edge-tts', '--voice', req.voiceId, '--text', req.text, '--write-media', input.outputPath];
      if (req.rate !== '0%' && req.rate !== '+0%') {
        args.push(`--rate=${req.rate}`);
      }
      await execFileAsync('uvx', args, { timeout: timeoutMs });
    } catch (err: unknown) {
      const e = err as { message?: string; stderr?: string; killed?: boolean; signal?: string };
      const stderrText = (e.stderr ?? '').trim();
      const msg = `${stderrText} ${e.message ?? String(err)}`.trim();
      const summary = stderrText
        ? stderrText.slice(-300)
        : e.killed || e.signal
          ? `Process killed (signal=${e.signal ?? 'timeout'})`
          : (e.message ?? String(err)).slice(0, 300);
      if (
        e.killed ||
        Boolean(e.signal) ||
        msg.includes('ConnectionClosedBeforeAudio') ||
        msg.includes('NoAudioReceived') ||
        msg.includes('WSServerHandshakeError') ||
        msg.includes('TimeoutError') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT') ||
        msg.includes('killed')
      ) {
        throw new ProviderError('RETRYABLE_TRANSIENT', this.name, `Edge TTS transient failure: ${summary}`, err);
      }
      throw new ProviderError('FATAL_PROVIDER_ERROR', this.name, `Edge TTS failed: ${summary}`, err);
    }

    const st = statSync(input.outputPath);
    if (st.size === 0) {
      throw new ProviderError('VALIDATION_ERROR', this.name, 'Edge TTS produced 0-byte audio file');
    }

    const checksum = createHash('sha256').update(readFileSync(input.outputPath)).digest('hex');
    return { filePath: input.outputPath, durationSeconds: 0, checksum };
  }
}

export class MockTestTtsProvider implements TtsProvider {
  readonly name = 'mock-test-tts';
  readonly capabilities: ProviderCapabilities = {};
  public calls = 0;

  constructor(
    private readonly handler: (
      callIndex: number,
      input: { text: string; voiceId: string; rate: string; outputPath: string }
    ) => Promise<{ filePath: string; durationSeconds: number; checksum: string }> | {
      filePath: string;
      durationSeconds: number;
      checksum: string;
    }
  ) {}

  async synthesize(input: {
    text: string;
    voiceId: string;
    rate: string;
    outputPath: string;
    policy?: RetryPolicy;
  }): Promise<{ filePath: string; durationSeconds: number; checksum: string }> {
    TtsRequestSchema.parse({ text: input.text, voiceId: input.voiceId, rate: input.rate, language: 'vi-VN' });
    this.calls += 1;
    return await this.handler(this.calls, input);
  }
}
