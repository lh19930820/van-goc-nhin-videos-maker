import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { SpeechAlignmentResult, SpeechAlignmentResultSchema } from '../domain/audio-schemas.js';
import { ProviderCapabilities, ProviderError, SpeechAlignmentProvider } from '../ports/providers.js';

interface WhisperWordJson {
  word: string;
  startTime: number;
  endTime: number;
  confidence?: number;
}

interface WhisperSegmentJson {
  segmentIndex: number;
  text: string;
  startTime: number;
  endTime: number;
  words?: WhisperWordJson[];
}

interface WhisperOutputJson {
  model: string;
  language: string;
  languageProbability: number;
  duration: number;
  segments: WhisperSegmentJson[];
}

export class FasterWhisperAlignmentAdapter implements SpeechAlignmentProvider {
  readonly name = 'faster-whisper-local';
  readonly capabilities: ProviderCapabilities = { supportsWordTimestamps: true };

  constructor(
    private readonly options: {
      modelSize?: 'tiny' | 'base' | 'small' | 'medium';
      scriptPath?: string;
      timeoutMs?: number;
    } = {},
  ) {}

  private async runWhisper(audioPath: string, expectedText: string): Promise<WhisperOutputJson> {
    if (!existsSync(audioPath)) {
      throw new ProviderError('VALIDATION_ERROR', this.name, `Audio file not found: ${audioPath}`);
    }
    const st = statSync(audioPath);
    if (st.size === 0) {
      throw new ProviderError('VALIDATION_ERROR', this.name, `Audio file is 0 bytes: ${audioPath}`);
    }

    const modelSize = this.options.modelSize ?? 'small';
    const scriptPath =
      this.options.scriptPath ?? resolve(process.cwd(), 'scripts', 'align_vi_whisper.py');
    const timeoutMs = this.options.timeoutMs ?? 180000;

    if (!existsSync(scriptPath)) {
      throw new ProviderError('FATAL_PROVIDER_ERROR', this.name, `Whisper script missing: ${scriptPath}`);
    }

    const args = ['run', '--offline', '--with', 'faster-whisper', 'python', scriptPath, audioPath, modelSize];
    if (expectedText.trim()) {
      args.push(expectedText.trim());
    }

    const stdout = await new Promise<string>((resolveOut, reject) => {
      const proc = spawn('uv', args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, HF_HUB_OFFLINE: '1' },
      });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        proc.kill('SIGKILL');
        reject(
          new ProviderError('RETRYABLE_TRANSIENT', this.name, `faster-whisper timed out after ${timeoutMs}ms`),
        );
      }, timeoutMs);

      proc.stdout.on('data', (c: Buffer) => {
        out += c.toString('utf-8');
      });
      proc.stderr.on('data', (c: Buffer) => {
        err += c.toString('utf-8');
      });
      proc.on('error', (e) => {
        clearTimeout(timer);
        reject(new ProviderError('FATAL_PROVIDER_ERROR', this.name, `uv spawn failed: ${e.message}`, e));
      });
      proc.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0) {
          reject(
            new ProviderError(
              'FATAL_PROVIDER_ERROR',
              this.name,
              `faster-whisper exited with code ${code}: ${err.slice(-500)}`,
            ),
          );
          return;
        }
        resolveOut(out.trim());
      });
    });

    const lines = stdout.split(/\r?\n/).filter((l) => l.trim().startsWith('{'));
    const jsonLine = lines[lines.length - 1];
    if (!jsonLine) {
      throw new ProviderError('VALIDATION_ERROR', this.name, 'faster-whisper produced no JSON output');
    }

    const parsed = JSON.parse(jsonLine) as WhisperOutputJson;
    if (!parsed.segments || parsed.segments.length === 0) {
      throw new ProviderError('VALIDATION_ERROR', this.name, 'faster-whisper recognized 0 speech segments');
    }
    return parsed;
  }

  async align(input: {
    audioPath: string;
    expectedText: string;
  }): Promise<Array<{ startMs: number; endMs: number; text: string }>> {
    const res = await this.runWhisper(input.audioPath, input.expectedText);
    return res.segments.map((s) => ({
      startMs: Math.round(s.startTime * 1000),
      endMs: Math.round(s.endTime * 1000),
      text: s.text,
    }));
  }

  async alignDetailed(input: {
    audioPath: string;
    audioAssetId: string;
    scriptVersionId: string;
    expectedText: string;
  }): Promise<{ result: SpeechAlignmentResult; audioDurationS: number; languageProbability: number }> {
    const res = await this.runWhisper(input.audioPath, input.expectedText);
    const hasWords = res.segments.every((s) => s.words && s.words.length > 0);

    const alignment = SpeechAlignmentResultSchema.parse({
      audioAssetId: input.audioAssetId,
      scriptVersionId: input.scriptVersionId,
      alignmentProvider: this.name,
      modelVersion: res.model,
      alignmentLevel: hasWords ? 'WORD_LEVEL' : 'SEGMENT_LEVEL',
      segments: res.segments.map((s, i) => ({
        segmentIndex: i,
        text: s.text.normalize('NFC'),
        startTime: s.startTime,
        endTime: s.endTime,
        words: s.words?.map((w) => ({
          word: w.word.normalize('NFC'),
          startTime: w.startTime,
          endTime: w.endTime,
          confidence: w.confidence,
        })),
      })),
    });

    return {
      result: alignment,
      audioDurationS: res.duration,
      languageProbability: res.languageProbability,
    };
  }
}

export class MockTestSpeechAlignmentProvider implements SpeechAlignmentProvider {
  readonly name = 'mock-test-alignment';
  readonly capabilities: ProviderCapabilities = { supportsWordTimestamps: false };
  public calls = 0;

  constructor(
    private readonly handler: (
      callIndex: number,
      input: { audioPath: string; expectedText: string }
    ) => Promise<Array<{ startMs: number; endMs: number; text: string }>> | Array<{
      startMs: number;
      endMs: number;
      text: string;
    }>
  ) {}

  async align(input: {
    audioPath: string;
    expectedText: string;
  }): Promise<Array<{ startMs: number; endMs: number; text: string }>> {
    this.calls += 1;
    return await this.handler(this.calls, input);
  }
}
