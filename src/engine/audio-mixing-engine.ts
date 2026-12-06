import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface AudioMixConfig {
  narrationPath: string;
  musicPath?: string | null;
  outputPath: string;
  targetDurationS: number;
  narrationVolumeDb?: number;
  narrationDelayS?: number;
  musicVolumeDb?: number;
  fadeInS?: number;
  fadeOutS?: number;
  enableDucking?: boolean;
  truePeakLimitLinear?: number; // 0.89 ~= -1.01 dBTP
}

export interface AudioMixResult {
  outputPath: string;
  mode: 'NARRATION_WITH_MUSIC' | 'NARRATION_ONLY';
  durationS: number;
  fileSizeBytes: number;
  checksumSha256: string;
  configSnapshot: {
    narrationVolumeDb: number;
    musicVolumeDb: number | null;
    fadeInS: number;
    fadeOutS: number;
    enableDucking: boolean;
    truePeakLimitLinear: number;
  };
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', (err) => reject(new Error(`ffmpeg mix spawn failed: ${err.message}`)));
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg audio mix exited ${code}: ${stderr.slice(-500)}`));
    });
  });
}

export class AudioMixingEngine {
  /**
   * Mixes primary narration with optional licensed background music into a clipped-protected
   * stereo 44100 Hz AAC track synchronized to targetDurationS.
   */
  async mix(input: AudioMixConfig): Promise<AudioMixResult> {
    if (!existsSync(input.narrationPath)) {
      throw new Error(`AudioMixingEngine: Narration file not found: ${input.narrationPath}`);
    }
    if (input.musicPath && !existsSync(input.musicPath)) {
      throw new Error(`AudioMixingEngine: Music file not found: ${input.musicPath}`);
    }
    if (!Number.isFinite(input.targetDurationS) || input.targetDurationS <= 0) {
      throw new Error(`AudioMixingEngine: Invalid targetDurationS (${input.targetDurationS})`);
    }

    const narrationVolumeDb = input.narrationVolumeDb ?? 0;
    const narrationDelayS = Math.max(0, input.narrationDelayS ?? 0);
    const delayMs = Math.round(narrationDelayS * 1000);
    const delayFilter = delayMs > 0 ? `,adelay=${delayMs}|${delayMs}` : '';
    const musicVolumeDb = input.musicVolumeDb ?? -24;
    const fadeInS = Math.max(0, input.fadeInS ?? 1.0);
    const fadeOutS = Math.max(0, input.fadeOutS ?? 1.5);
    const enableDucking = input.enableDucking ?? false;
    const truePeakLimitLinear = input.truePeakLimitLinear ?? 0.89;
    const dur = input.targetDurationS;

    await mkdir(dirname(input.outputPath), { recursive: true });

    const args: string[] = ['-y', '-i', input.narrationPath];

    if (input.musicPath) {
      args.push('-stream_loop', '-1', '-i', input.musicPath);
      const fadeOutStart = Math.max(0, Number((dur - fadeOutS).toFixed(3)));

      const narFilter = `[0:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${delayFilter},apad=whole_dur=${dur},atrim=0:${dur},volume=${narrationVolumeDb}dB`;
      const musBase = `[1:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,atrim=0:${dur},volume=${musicVolumeDb}dB,afade=t=in:st=0:d=${fadeInS},afade=t=out:st=${fadeOutStart}:d=${fadeOutS}`;

      let filterComplex: string;
      if (enableDucking) {
        filterComplex =
          `${narFilter},asplit=2[nar][nar_sc];` +
          `${musBase}[mus_raw];` +
          `[mus_raw][nar_sc]sidechaincompress=threshold=0.03:ratio=4:attack=20:release=250[mus_ducked];` +
          `[nar][mus_ducked]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=${truePeakLimitLinear}:attack=5:release=50[aout]`;
      } else {
        filterComplex =
          `${narFilter}[nar];` +
          `${musBase}[mus];` +
          `[nar][mus]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=${truePeakLimitLinear}:attack=5:release=50[aout]`;
      }

      args.push('-filter_complex', filterComplex, '-map', '[aout]');
    } else {
      const af = `aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${delayFilter},apad=whole_dur=${dur},atrim=0:${dur},volume=${narrationVolumeDb}dB,alimiter=limit=${truePeakLimitLinear}:attack=5:release=50`;
      args.push('-af', af);
    }

    args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2', '-t', String(dur), input.outputPath);

    await runFfmpeg(args);

    const st = await stat(input.outputPath);
    const bytes = await readFile(input.outputPath);
    const checksumSha256 = createHash('sha256').update(bytes).digest('hex');

    return {
      outputPath: input.outputPath,
      mode: input.musicPath ? 'NARRATION_WITH_MUSIC' : 'NARRATION_ONLY',
      durationS: dur,
      fileSizeBytes: st.size,
      checksumSha256,
      configSnapshot: {
        narrationVolumeDb,
        musicVolumeDb: input.musicPath ? musicVolumeDb : null,
        fadeInS: input.musicPath ? fadeInS : 0,
        fadeOutS: input.musicPath ? fadeOutS : 0,
        enableDucking: input.musicPath ? enableDucking : false,
        truePeakLimitLinear,
      },
    };
  }
}
