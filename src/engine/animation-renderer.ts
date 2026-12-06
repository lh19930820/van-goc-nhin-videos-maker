import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { RigDefinition } from '../domain/rig-schemas.js';
import { AnimationActionId } from '../domain/storyboard-schemas.js';
import { EvaluatedFrame } from './animation-engine.js';

export interface RenderOptions {
  width?: number;
  height?: number;
  fps?: number;
  format: 'mp4' | 'gif';
  outputPath: string;
  actionId?: AnimationActionId;
  background?: 'dark' | 'light';
  expression?: 'neutral' | 'thinking' | 'disappointed' | 'talking';
}

export interface RenderResult {
  outputPath: string;
  format: 'mp4' | 'gif';
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  checksumSha256: string;
  spritePath: string;
}

const APPROVED_SPRITE_MAP: Partial<Record<AnimationActionId, string>> = {
  idle_breathing: join('assets', 'characters', 'official', 'poses', '01-standing-front.png'),
  walking: join('assets', 'characters', 'official', 'poses', '04-walking.png'),
  sitting: join('assets', 'characters', 'official', 'poses', '05-sitting-thinking.png'),
  thinking: join('assets', 'characters', 'official', 'poses', '05-sitting-thinking.png'),
  disappointed: join('assets', 'characters', 'official', 'expressions', '03-sad.png'),
  pointing: join('assets', 'characters', 'official', 'poses', '06-explaining.png'),
};

export function getApprovedSpritePath(
  actionId: AnimationActionId,
  baseDir: string = process.cwd(),
): string {
  const relPath = APPROVED_SPRITE_MAP[actionId];
  if (!relPath) {
    throw new Error(
      `UnsupportedActionSpriteError: No approved sprite asset mapped for action "${actionId}"`,
    );
  }
  const fullPath = join(baseDir, relPath);
  if (!existsSync(fullPath)) {
    throw new Error(`MissingApprovedSpriteError: Approved sprite file not found at ${fullPath}`);
  }
  return fullPath;
}

async function loadSpriteWithTransparentOuterBg(
  spritePath: string,
): Promise<{ rgba: Uint8Array; width: number; height: number }> {
  // Probe dimensions first
  const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
    const proc = spawn(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_streams', spritePath],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    let out = '';
    proc.stdout.on('data', (c: Buffer) => {
      out += c.toString('utf-8');
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffprobe failed: ${code}`));
      const parsed = JSON.parse(out) as { streams?: Array<{ width?: number; height?: number }> };
      const s = parsed.streams?.[0];
      if (!s?.width || !s?.height) return reject(new Error('Missing sprite dimensions'));
      resolve({ width: s.width, height: s.height });
    });
  });

  // Decode to raw RGBA
  const raw = await new Promise<Buffer>((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      ['-v', 'quiet', '-i', spritePath, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const chunks: Buffer[] = [];
    proc.stdout.on('data', (c: Buffer) => chunks.push(c));
    proc.on('error', reject);
    proc.on('close', (code) =>
      code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg decode failed: ${code}`)),
    );
  });

  const rgba = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  const { width, height } = dims;
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const isLight = (idx: number): boolean => {
    const p = idx * 4;
    return rgba[p]! > 230 && rgba[p + 1]! > 230 && rgba[p + 2]! > 230;
  };

  const enqueue = (x: number, y: number): void => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const idx = y * width + x;
    if (visited[idx] || !isLight(idx)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < width; x++) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++]!;
    rgba[idx * 4 + 3] = 0;
    const x = idx % width;
    const y = (idx - x) / width;
    enqueue(x + 1, y);
    enqueue(x - 1, y);
    enqueue(x, y + 1);
    enqueue(x, y - 1);
  }

  return { rgba, width, height };
}

/**
 * Renders 2D character animations by compositing the exact approved Stickman Concept A
 * PNG sprites via FFmpeg, preserving original proportions, alpha, and visual identity.
 */
export class AnimationRenderer {
  async renderToFile(
    _rig: RigDefinition,
    frames: EvaluatedFrame[],
    options: RenderOptions,
  ): Promise<RenderResult> {
    const width = options.width ?? 540;
    const height = options.height ?? 960;
    const fps = options.fps ?? 30;
    const actionId = options.actionId ?? 'idle_breathing';
    const durationS = Math.max(0.1, frames.length / fps);
    const bgHex = options.background === 'light' ? '0xFFFFFF' : '0x1F1F1F';

    const spritePath = getApprovedSpritePath(actionId);
    const sprite = await loadSpriteWithTransparentOuterBg(spritePath);
    await mkdir(dirname(options.outputPath), { recursive: true });

    const spriteWidth = Math.round(width * 0.72);
    const overlayExpr =
      actionId === 'walking'
        ? `x='(W-w)/2+sin(2*PI*t/2.0)*18':y='(H-h)/2+abs(sin(2*PI*t/1.0))*4'`
        : `x='(W-w)/2':y='(H-h)/2+sin(2*PI*t/2.0)*5'`;

    const filterComplex =
      options.format === 'gif'
        ? `[1:v]loop=loop=-1:size=1:start=0,scale=${spriteWidth}:-1:flags=lanczos[fg];[0:v][fg]overlay=${overlayExpr}:shortest=1,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`
        : `[1:v]loop=loop=-1:size=1:start=0,scale=${spriteWidth}:-1:flags=lanczos[fg];[0:v][fg]overlay=${overlayExpr}:shortest=1,format=yuv420p`;

    const args = [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=${bgHex}:s=${width}x${height}:r=${fps}:d=${durationS}`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      `${sprite.width}x${sprite.height}`,
      '-framerate',
      String(fps),
      '-i',
      'pipe:0',
      '-filter_complex',
      filterComplex,
      '-t',
      String(durationS),
    ];

    if (options.format === 'mp4') {
      args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
    }

    args.push(options.outputPath);

    await new Promise<void>((resolve, reject) => {
      const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
      let stderr = '';

      proc.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf-8');
      });

      proc.on('error', (err) => {
        reject(new Error(`Failed to spawn ffmpeg: ${err.message}`));
      });

      proc.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-500)}`));
        }
      });

      proc.stdin.write(Buffer.from(sprite.rgba.buffer, sprite.rgba.byteOffset, sprite.rgba.byteLength));
      proc.stdin.end();
    });

    const fileBytes = await readFile(options.outputPath);
    const checksumSha256 = createHash('sha256').update(fileBytes).digest('hex');

    return {
      outputPath: options.outputPath,
      format: options.format,
      width,
      height,
      fps,
      frameCount: frames.length,
      checksumSha256,
      spritePath,
    };
  }
}
