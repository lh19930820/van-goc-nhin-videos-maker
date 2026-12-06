import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { Timeline } from './timeline-builder.js';

export interface VideoValidationExpectation {
  width?: number;
  height?: number;
  fps?: number;
  codec?: string;
  pixelFormat?: string;
  expectedChecksumSha256?: string;
  durationToleranceS?: number;
  checkBlackFrames?: boolean;
}

export interface VideoValidationResult {
  valid: boolean;
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  codec: string;
  pixelFormat: string;
  durationS: number;
  frameCount: number;
  fileSizeBytes: number;
  checksumSha256: string;
  audioStatus: 'NOT_INTEGRATED' | 'INTEGRATED';
  unexpectedBlackSegments?: number;
  errors: string[];
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  r_frame_rate?: string;
  nb_frames?: string;
  duration?: string;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: {
    duration?: string;
    size?: string;
  };
}

function parseFrameRate(rate?: string): number {
  if (!rate) return 0;
  const parts = rate.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    return den > 0 ? num / den : 0;
  }
  return Number(rate) || 0;
}

function runFfprobe(filePath: string): Promise<FfprobeOutput> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (c: Buffer) => {
      stdout += c.toString('utf-8');
    });
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', (err) => reject(new Error(`ffprobe spawn failed: ${err.message}`)));
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`ffprobe exited with code ${code}: ${stderr}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout) as FfprobeOutput);
      } catch (err) {
        reject(new Error(`ffprobe JSON parse failed: ${(err as Error).message}`));
      }
    });
  });
}

function runFullDecodeCheck(filePath: string): Promise<string[]> {
  return new Promise((resolve) => {
    const proc = spawn('ffmpeg', ['-v', 'error', '-i', filePath, '-f', 'null', '-'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', (err) => resolve([`ffmpeg decode spawn failed: ${err.message}`]));
    proc.on('close', (code) => {
      const errs: string[] = [];
      if (code !== 0) {
        errs.push(`ffmpeg full decode exited with code ${code}`);
      }
      if (stderr.trim().length > 0) {
        errs.push(`ffmpeg decode errors: ${stderr.trim().slice(0, 400)}`);
      }
      resolve(errs);
    });
  });
}

function runBlackDetect(filePath: string): Promise<number> {
  return new Promise((resolve) => {
    const proc = spawn(
      'ffmpeg',
      ['-v', 'info', '-i', filePath, '-vf', 'blackdetect=d=0.5:pix_th=0.10', '-f', 'null', '-'],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', () => resolve(0));
    proc.on('close', () => {
      const matches = stderr.match(/black_start:/g);
      resolve(matches ? matches.length : 0);
    });
  });
}

export class VideoOutputValidator {
  async validate(
    filePath: string,
    timeline: Timeline,
    expectation: VideoValidationExpectation = {},
  ): Promise<VideoValidationResult> {
    const targetWidth = expectation.width ?? 1080;
    const targetHeight = expectation.height ?? 1920;
    const targetFps = expectation.fps ?? 30;
    const targetCodec = expectation.codec ?? 'h264';
    const targetPixFmt = expectation.pixelFormat ?? 'yuv420p';
    const durationToleranceS = expectation.durationToleranceS ?? 0.5;

    const errors: string[] = [];

    if (!existsSync(filePath)) {
      return {
        valid: false,
        outputPath: filePath,
        width: 0,
        height: 0,
        fps: 0,
        codec: '',
        pixelFormat: '',
        durationS: 0,
        frameCount: 0,
        fileSizeBytes: 0,
        checksumSha256: '',
        audioStatus: 'NOT_INTEGRATED',
        errors: [`Output file does not exist: ${filePath}`],
      };
    }

    const fileStat = await stat(filePath);
    if (fileStat.size === 0) {
      errors.push('Output file is 0 bytes');
    }

    const fileBytes = await readFile(filePath);
    const checksumSha256 = createHash('sha256').update(fileBytes).digest('hex');

    if (
      expectation.expectedChecksumSha256 &&
      checksumSha256 !== expectation.expectedChecksumSha256
    ) {
      errors.push(
        `Checksum mismatch: expected ${expectation.expectedChecksumSha256}, got ${checksumSha256}`,
      );
    }

    let probe: FfprobeOutput;
    try {
      probe = await runFfprobe(filePath);
    } catch (err) {
      return {
        valid: false,
        outputPath: filePath,
        width: 0,
        height: 0,
        fps: 0,
        codec: '',
        pixelFormat: '',
        durationS: 0,
        frameCount: 0,
        fileSizeBytes: fileStat.size,
        checksumSha256,
        audioStatus: 'NOT_INTEGRATED',
        errors: [...errors, (err as Error).message],
      };
    }

    const streams = probe.streams ?? [];
    const videoStream = streams.find((s) => s.codec_type === 'video');
    const audioStream = streams.find((s) => s.codec_type === 'audio');
    const audioStatus: 'NOT_INTEGRATED' | 'INTEGRATED' = audioStream
      ? 'INTEGRATED'
      : 'NOT_INTEGRATED';

    if (!videoStream) {
      errors.push('Missing video stream');
      return {
        valid: false,
        outputPath: filePath,
        width: 0,
        height: 0,
        fps: 0,
        codec: '',
        pixelFormat: '',
        durationS: 0,
        frameCount: 0,
        fileSizeBytes: fileStat.size,
        checksumSha256,
        audioStatus,
        errors,
      };
    }

    const width = videoStream.width ?? 0;
    const height = videoStream.height ?? 0;
    const fps = parseFrameRate(videoStream.r_frame_rate);
    const codec = videoStream.codec_name ?? '';
    const pixelFormat = videoStream.pix_fmt ?? '';
    const durationS = Number(probe.format?.duration ?? videoStream.duration ?? 0);
    const frameCount = Number(videoStream.nb_frames ?? Math.round(durationS * fps));

    if (width !== targetWidth || height !== targetHeight) {
      errors.push(`Resolution mismatch: expected ${targetWidth}x${targetHeight}, got ${width}x${height}`);
    }
    if (Math.abs(fps - targetFps) > 0.5) {
      errors.push(`FPS mismatch: expected ${targetFps}, got ${fps}`);
    }
    if (codec !== targetCodec) {
      errors.push(`Codec mismatch: expected ${targetCodec}, got ${codec}`);
    }
    const pixFmtOk =
      pixelFormat === targetPixFmt ||
      (targetPixFmt === 'yuv420p' && pixelFormat === 'yuvj420p');
    if (!pixFmtOk) {
      errors.push(`Pixel format mismatch: expected ${targetPixFmt}, got ${pixelFormat}`);
    }
    if (Math.abs(durationS - timeline.totalDuration) > durationToleranceS) {
      errors.push(
        `Duration mismatch: expected ~${timeline.totalDuration}s, got ${durationS}s`,
      );
    }
    if (frameCount <= 0) {
      errors.push(`Invalid frame count: ${frameCount}`);
    }

    const decodeErrors = await runFullDecodeCheck(filePath);
    errors.push(...decodeErrors);

    let unexpectedBlackSegments: number | undefined;
    if (expectation.checkBlackFrames) {
      unexpectedBlackSegments = await runBlackDetect(filePath);
      if (unexpectedBlackSegments > 0) {
        errors.push(`Detected ${unexpectedBlackSegments} unexpected sustained black segment(s) (>= 0.5s)`);
      }
    }

    return {
      valid: errors.length === 0,
      outputPath: filePath,
      width,
      height,
      fps,
      codec,
      pixelFormat,
      durationS,
      frameCount,
      fileSizeBytes: fileStat.size,
      checksumSha256,
      audioStatus,
      unexpectedBlackSegments,
      errors,
    };
  }
}
