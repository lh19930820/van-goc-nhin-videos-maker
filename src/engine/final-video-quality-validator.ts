import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';

export type FinalQcSeverity = 'VALIDATION_ERROR' | 'QUALITY_WARNING';
export type FinalQcStatus = 'QUALITY_PASS' | 'QUALITY_WARNING' | 'VALIDATION_ERROR';

export interface FinalQcIssue {
  code: string;
  severity: FinalQcSeverity;
  message: string;
}

export interface LoudnessMetrics {
  meanVolumeDb: number | null;
  maxVolumeDb: number | null;
  integratedLufs: number | null;
  truePeakDbTp: number | null;
}

export interface FinalQcExpectation {
  expectedDurationS: number;
  expectAudio?: boolean;
  assPath?: string;
  expectHookTitle?: boolean;
  expectSubtitles?: boolean;
  expectedChecksumSha256?: string;
}

export interface FinalQcReport {
  status: FinalQcStatus;
  outputPath: string;
  fileSizeBytes: number;
  checksumSha256: string;
  video: {
    codec: string;
    width: number;
    height: number;
    fps: number;
    pixelFormat: string;
    durationS: number;
  } | null;
  audio: {
    codec: string;
    sampleRate: number;
    channels: number;
    durationS: number;
  } | null;
  loudness: LoudnessMetrics;
  issues: FinalQcIssue[];
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  r_frame_rate?: string;
  sample_rate?: string;
  channels?: number;
  duration?: string;
}

interface FfprobeJson {
  streams?: FfprobeStream[];
  format?: { duration?: string };
}

function parseFps(rate?: string): number {
  if (!rate) return 0;
  const parts = rate.split('/');
  if (parts.length === 2) {
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    return b > 0 ? a / b : 0;
  }
  return Number(rate) || 0;
}

async function runFfprobe(filePath: string): Promise<FfprobeJson> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let out = '';
    let err = '';
    proc.stdout.on('data', (c: Buffer) => {
      out += c.toString('utf-8');
    });
    proc.stderr.on('data', (c: Buffer) => {
      err += c.toString('utf-8');
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffprobe failed (${code}): ${err}`));
      resolve(JSON.parse(out) as FfprobeJson);
    });
  });
}

async function runFullDecode(filePath: string): Promise<string[]> {
  return new Promise((resolve) => {
    const proc = spawn('ffmpeg', ['-v', 'error', '-i', filePath, '-f', 'null', '-'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let err = '';
    proc.stderr.on('data', (c: Buffer) => {
      err += c.toString('utf-8');
    });
    proc.on('error', (e) => resolve([`ffmpeg decode error: ${e.message}`]));
    proc.on('close', (code) => {
      const msgs: string[] = [];
      if (code !== 0) msgs.push(`ffmpeg decode exited ${code}`);
      if (err.trim()) msgs.push(err.trim().slice(0, 400));
      resolve(msgs);
    });
  });
}

async function measureAudioLoudness(filePath: string): Promise<LoudnessMetrics> {
  return new Promise((resolve) => {
    const proc = spawn(
      'ffmpeg',
      ['-i', filePath, '-af', 'volumedetect,ebur128=peak=true', '-f', 'null', '-'],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', () =>
      resolve({ meanVolumeDb: null, maxVolumeDb: null, integratedLufs: null, truePeakDbTp: null }),
    );
    proc.on('close', () => {
      const meanMatch = stderr.match(/mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
      const maxMatch = stderr.match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
      // EBUR128 Summary block at end of stderr
      const lufsMatch = stderr.match(/Summary:[\s\S]*?I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/);
      const peakMatch = stderr.match(/True peak:[\s\S]*?Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/);

      resolve({
        meanVolumeDb: meanMatch ? Number(meanMatch[1]) : null,
        maxVolumeDb: maxMatch ? Number(maxMatch[1]) : null,
        integratedLufs: lufsMatch ? Number(lufsMatch[1]) : null,
        truePeakDbTp: peakMatch ? Number(peakMatch[1]) : null,
      });
    });
  });
}

export class FinalVideoQualityValidator {
  async validate(filePath: string, exp: FinalQcExpectation): Promise<FinalQcReport> {
    const issues: FinalQcIssue[] = [];
    const expectAudio = exp.expectAudio ?? true;

    if (!existsSync(filePath)) {
      return {
        status: 'VALIDATION_ERROR',
        outputPath: filePath,
        fileSizeBytes: 0,
        checksumSha256: '',
        video: null,
        audio: null,
        loudness: { meanVolumeDb: null, maxVolumeDb: null, integratedLufs: null, truePeakDbTp: null },
        issues: [{ code: 'FILE_MISSING', severity: 'VALIDATION_ERROR', message: `Missing output file: ${filePath}` }],
      };
    }

    const st = await stat(filePath);
    if (st.size === 0) {
      issues.push({ code: 'EMPTY_FILE', severity: 'VALIDATION_ERROR', message: 'Output MP4 is 0 bytes' });
    }

    const bytes = await readFile(filePath);
    const checksumSha256 = createHash('sha256').update(bytes).digest('hex');
    if (exp.expectedChecksumSha256 && checksumSha256 !== exp.expectedChecksumSha256) {
      issues.push({
        code: 'CHECKSUM_MISMATCH',
        severity: 'VALIDATION_ERROR',
        message: `Expected checksum ${exp.expectedChecksumSha256}, got ${checksumSha256}`,
      });
    }

    const probe = await runFfprobe(filePath);
    const streams = probe.streams ?? [];
    const vStream = streams.find((s) => s.codec_type === 'video');
    const aStream = streams.find((s) => s.codec_type === 'audio');

    const video = vStream
      ? {
          codec: vStream.codec_name ?? '',
          width: vStream.width ?? 0,
          height: vStream.height ?? 0,
          fps: parseFps(vStream.r_frame_rate),
          pixelFormat: vStream.pix_fmt ?? '',
          durationS: Number(vStream.duration ?? probe.format?.duration ?? 0),
        }
      : null;

    if (!video) {
      issues.push({ code: 'MISSING_VIDEO_STREAM', severity: 'VALIDATION_ERROR', message: 'No video stream found' });
    } else {
      if (video.width !== 1080 || video.height !== 1920) {
        issues.push({
          code: 'INVALID_RESOLUTION',
          severity: 'VALIDATION_ERROR',
          message: `Expected 1080x1920, got ${video.width}x${video.height}`,
        });
      }
      if (Math.abs(video.fps - 30) > 0.5) {
        issues.push({ code: 'INVALID_FPS', severity: 'VALIDATION_ERROR', message: `Expected 30fps, got ${video.fps}` });
      }
      if (video.codec !== 'h264') {
        issues.push({ code: 'INVALID_VIDEO_CODEC', severity: 'VALIDATION_ERROR', message: `Expected h264, got ${video.codec}` });
      }
      if (video.pixelFormat !== 'yuv420p') {
        issues.push({
          code: 'INVALID_PIXEL_FORMAT',
          severity: 'VALIDATION_ERROR',
          message: `Expected yuv420p, got ${video.pixelFormat}`,
        });
      }
      if (Math.abs(video.durationS - exp.expectedDurationS) > 0.6) {
        issues.push({
          code: 'VIDEO_DURATION_MISMATCH',
          severity: 'VALIDATION_ERROR',
          message: `Expected ~${exp.expectedDurationS}s, got ${video.durationS}s`,
        });
      }
    }

    const audio = aStream
      ? {
          codec: aStream.codec_name ?? '',
          sampleRate: Number(aStream.sample_rate ?? 0),
          channels: aStream.channels ?? 0,
          durationS: Number(aStream.duration ?? probe.format?.duration ?? 0),
        }
      : null;

    let loudness: LoudnessMetrics = {
      meanVolumeDb: null,
      maxVolumeDb: null,
      integratedLufs: null,
      truePeakDbTp: null,
    };

    if (expectAudio) {
      if (!audio) {
        issues.push({ code: 'MISSING_AUDIO_STREAM', severity: 'VALIDATION_ERROR', message: 'Expected audio stream, found none' });
      } else {
        if (audio.codec !== 'aac') {
          issues.push({ code: 'INVALID_AUDIO_CODEC', severity: 'VALIDATION_ERROR', message: `Expected aac, got ${audio.codec}` });
        }
        if (audio.sampleRate !== 44100 || audio.channels !== 2) {
          issues.push({
            code: 'INVALID_AUDIO_FORMAT',
            severity: 'VALIDATION_ERROR',
            message: `Expected 44100Hz 2ch, got ${audio.sampleRate}Hz ${audio.channels}ch`,
          });
        }
        if (video && Math.abs(audio.durationS - video.durationS) > 0.6) {
          issues.push({
            code: 'AV_DURATION_DESYNC',
            severity: 'VALIDATION_ERROR',
            message: `Audio (${audio.durationS}s) and Video (${video.durationS}s) duration differ by > 0.6s`,
          });
        }

        loudness = await measureAudioLoudness(filePath);
        if (loudness.maxVolumeDb !== null && loudness.maxVolumeDb >= 0.0) {
          issues.push({
            code: 'AUDIO_CLIPPING',
            severity: 'VALIDATION_ERROR',
            message: `Audio maxVolumeDb (${loudness.maxVolumeDb} dB) >= 0.0 dB (clipping detected)`,
          });
        }
        if (loudness.meanVolumeDb !== null && loudness.meanVolumeDb < -60.0) {
          issues.push({
            code: 'AUDIO_SILENT',
            severity: 'VALIDATION_ERROR',
            message: `Audio meanVolumeDb (${loudness.meanVolumeDb} dB) < -60 dB (unexpectedly silent)`,
          });
        }
        if (loudness.truePeakDbTp !== null && loudness.truePeakDbTp > -0.9) {
          issues.push({
            code: 'TRUE_PEAK_HIGH',
            severity: 'QUALITY_WARNING',
            message: `True peak (${loudness.truePeakDbTp} dBTP) exceeds -1.0 dBTP target`,
          });
        }
        if (loudness.integratedLufs !== null && (loudness.integratedLufs < -26.0 || loudness.integratedLufs > -10.0)) {
          issues.push({
            code: 'LOUDNESS_OUT_OF_RANGE',
            severity: 'QUALITY_WARNING',
            message: `Integrated loudness (${loudness.integratedLufs} LUFS) outside [-26, -10] LUFS range`,
          });
        }
      }
    }

    const decodeErrs = await runFullDecode(filePath);
    for (const err of decodeErrs) {
      issues.push({ code: 'FFMPEG_DECODE_ERROR', severity: 'VALIDATION_ERROR', message: err });
    }

    if (exp.assPath) {
      if (!existsSync(exp.assPath)) {
        issues.push({ code: 'MISSING_SUBTITLE_FILE', severity: 'VALIDATION_ERROR', message: `Missing ASS file: ${exp.assPath}` });
      } else {
        const assContent = await readFile(exp.assPath, 'utf-8');
        if (exp.expectSubtitles && !assContent.includes('Dialogue: 0,')) {
          issues.push({ code: 'MISSING_SUBTITLE_DIALOGUE', severity: 'VALIDATION_ERROR', message: 'ASS file has no narration subtitle cues' });
        }
        if (exp.expectHookTitle && !assContent.includes('HookTitle')) {
          issues.push({ code: 'MISSING_HOOK_TITLE', severity: 'VALIDATION_ERROR', message: 'ASS file is missing HookTitle layer' });
        }
      }
    }

    const hasError = issues.some((i) => i.severity === 'VALIDATION_ERROR');
    const hasWarning = issues.some((i) => i.severity === 'QUALITY_WARNING');
    const status: FinalQcStatus = hasError
      ? 'VALIDATION_ERROR'
      : hasWarning
        ? 'QUALITY_WARNING'
        : 'QUALITY_PASS';

    return {
      status,
      outputPath: filePath,
      fileSizeBytes: st.size,
      checksumSha256,
      video,
      audio,
      loudness,
      issues,
    };
  }
}
