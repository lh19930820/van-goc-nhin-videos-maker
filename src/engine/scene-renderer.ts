import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { toFfmpegColor, VGN_REEL_LAYOUT_V1 } from '../config/reel-layout.js';
import { CameraMotion, TimelineScene } from './timeline-builder.js';

export interface SceneRenderOptions {
  width?: number;
  height?: number;
  fps?: number;
  timeoutMs?: number;
}

export interface RenderedSceneSegment {
  sceneIndex: number;
  intermediatePath: string;
  durationS: number;
}

function runFfmpeg(args: string[], timeoutMs = 60000): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`ffmpeg timed out after ${timeoutMs}ms`));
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
        reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-500)}`));
      }
    });
  });
}

function buildCameraFilter(
  motion: CameraMotion,
  width: number,
  height: number,
  fps: number,
  durationS: number,
  bgColor: string,
): string {
  const totalFrames = Math.max(1, Math.round(durationS * fps));
  switch (motion) {
    case 'static':
      return `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${bgColor}`;
    case 'zoom_in':
      return `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=decrease,pad=${width * 2}:${height * 2}:(ow-iw)/2:(oh-ih)/2:color=${bgColor},zoompan=z='min(zoom+0.0008,1.12)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=${fps}`;
    case 'zoom_out':
      return `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=decrease,pad=${width * 2}:${height * 2}:(ow-iw)/2:(oh-ih)/2:color=${bgColor},zoompan=z='max(1.12-0.0008*on,1.0)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=${fps}`;
    case 'pan':
      return `scale=${Math.round(width * 1.08)}:${height}:force_original_aspect_ratio=decrease,pad=${Math.round(width * 1.08)}:${height}:(ow-iw)/2:(oh-ih)/2:color=${bgColor},crop=${width}:${height}:'min(iw-${width},max(0,(iw-${width})*t/${durationS}))':0`;
  }
}

export class SceneRenderer {
  /**
   * Renders a single TimelineScene to a normalized intermediate MP4 (1080x1920, 30fps, H.264, yuv420p).
   */
  async renderScene(
    scene: TimelineScene,
    outputPath: string,
    options: SceneRenderOptions = {},
  ): Promise<RenderedSceneSegment> {
    const width = options.width ?? VGN_REEL_LAYOUT_V1.canvas.width;
    const height = options.height ?? VGN_REEL_LAYOUT_V1.canvas.height;
    const fps = options.fps ?? VGN_REEL_LAYOUT_V1.canvas.fps;
    const timeoutMs = options.timeoutMs ?? 60000;
    const bgColor = toFfmpegColor(VGN_REEL_LAYOUT_V1.backgroundColor);

    await mkdir(dirname(outputPath), { recursive: true });

    const { animationAssetPath, imageAssetPath } = scene.assetReferences;
    if (!animationAssetPath && !imageAssetPath) {
      throw new Error(
        `SceneRenderer: Scene ${scene.sceneIndex} has neither animationAssetPath nor imageAssetPath`,
      );
    }

    const filters: string[] = [];
    if (animationAssetPath) {
      filters.push(
        `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${bgColor}`,
      );
    } else {
      filters.push(buildCameraFilter(scene.cameraMotion, width, height, fps, scene.duration, bgColor));
    }

    if (scene.transitionIn === 'fade_in' && scene.transitionDurationS > 0) {
      filters.push(`fade=t=in:st=0:d=${scene.transitionDurationS}`);
    }
    if (scene.transitionOut === 'fade_out' && scene.transitionDurationS > 0) {
      const fadeStart = Math.max(0, scene.duration - scene.transitionDurationS);
      filters.push(`fade=t=out:st=${fadeStart}:d=${scene.transitionDurationS}`);
    }
    filters.push(`fps=${fps}`, 'scale=in_range=full:out_range=tv', 'format=yuv420p');

    const vf = filters.join(',');
    const args: string[] = ['-y'];

    if (animationAssetPath) {
      args.push('-stream_loop', '-1', '-i', animationAssetPath);
    } else if (imageAssetPath) {
      args.push('-loop', '1', '-framerate', String(fps), '-i', imageAssetPath);
    }

    args.push(
      '-t',
      String(scene.duration),
      '-vf',
      vf,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(fps),
      '-an',
      outputPath,
    );

    await runFfmpeg(args, timeoutMs);

    return {
      sceneIndex: scene.sceneIndex,
      intermediatePath: outputPath,
      durationS: scene.duration,
    };
  }
}
