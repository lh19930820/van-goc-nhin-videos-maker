import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { RenderedSceneSegment } from './scene-renderer.js';

export interface ComposeOptions {
  outputPath: string;
  tempDir: string;
  fps?: number;
  timeoutMs?: number;
}

export interface ComposeResult {
  outputPath: string;
  fileSizeBytes: number;
  checksumSha256: string;
}

function runFfmpeg(args: string[], timeoutMs = 120000): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`ffmpeg compose timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to spawn ffmpeg: ${err.message}`));
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`ffmpeg compose exited with code ${code}: ${stderr.slice(-500)}`));
      }
    });
  });
}

export class VideoComposer {
  /**
   * Composes ordered RenderedSceneSegments into a final H.264/yuv420p MP4 with +faststart.
   * Cleans up the concat list file after completion or failure.
   */
  async compose(
    segments: RenderedSceneSegment[],
    options: ComposeOptions,
  ): Promise<ComposeResult> {
    if (segments.length === 0) {
      throw new Error('VideoComposer: Cannot compose 0 segments');
    }

    const fps = options.fps ?? 30;
    const timeoutMs = options.timeoutMs ?? 120000;
    await mkdir(dirname(options.outputPath), { recursive: true });
    await mkdir(options.tempDir, { recursive: true });

    const ordered = [...segments].sort((a, b) => a.sceneIndex - b.sceneIndex);
    const concatListPath = join(options.tempDir, `concat-${Date.now()}.txt`);
    const concatContent = ordered
      .map((s) => `file '${s.intermediatePath.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`)
      .join('\n');

    await writeFile(concatListPath, concatContent, 'utf-8');

    try {
      const args = [
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        concatListPath,
        '-c:v',
        'libx264',
        '-vf',
        'scale=in_range=full:out_range=tv,format=yuv420p',
        '-pix_fmt',
        'yuv420p',
        '-color_range',
        'tv',
        '-r',
        String(fps),
        '-movflags',
        '+faststart',
        '-an',
        options.outputPath,
      ];

      await runFfmpeg(args, timeoutMs);

      const fileStat = await stat(options.outputPath);
      const fileBytes = await readFile(options.outputPath);
      const checksumSha256 = createHash('sha256').update(fileBytes).digest('hex');

      return {
        outputPath: options.outputPath,
        fileSizeBytes: fileStat.size,
        checksumSha256,
      };
    } finally {
      await rm(concatListPath, { force: true }).catch(() => undefined);
    }
  }
}
