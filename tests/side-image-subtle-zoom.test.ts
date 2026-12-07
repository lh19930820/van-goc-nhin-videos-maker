import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildCameraFilter, SceneRenderer } from '../src/engine/scene-renderer.js';

const execFileAsync = promisify(execFile);

describe('Minimal Side Image Subtle Zoom (1.00 -> 1.04)', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'vgn-side-zoom-'));
  });

  afterEach(() => {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore transient lock
    }
  });

  it('applies subtle 1.00 -> 1.04 zoom filter preserving aspect ratio and pad for side images', () => {
    const fStatic = buildCameraFilter('static', 1080, 1920, 30, 3.0, '#141418');
    const fZoomIn = buildCameraFilter('zoom_in', 1080, 1920, 30, 3.0, '#141418');

    expect(fStatic).toContain('force_original_aspect_ratio=decrease');
    expect(fStatic).toContain("z='min(1.0+0.04*(on/89),1.04)'");
    expect(fStatic).toContain('s=1080x1920:fps=30');
    expect(fZoomIn).toBe(fStatic);
  });

  it('renders side image with subtle zoom at exact duration, 1080x1920, 30fps without modifying timing', async () => {
    const sceneImg = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test', 'scene-01.jpg');
    expect(existsSync(sceneImg)).toBe(true);

    const outMp4 = join(tempDir, 'side-zoom.mp4');
    const renderer = new SceneRenderer();
    const res = await renderer.renderScene(
      {
        sceneIndex: 0,
        startTime: 0,
        endTime: 3,
        duration: 3,
        transitionIn: 'cut',
        transitionOut: 'cut',
        transitionDurationS: 0,
        cameraMotion: 'static',
        animationMode: 'AI_I2V',
        assetReferences: { imageAssetPath: sceneImg },
      },
      outMp4,
    );

    expect(res.durationS).toBe(3);
    expect(existsSync(outMp4)).toBe(true);

    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_streams',
      outMp4,
    ]);
    const parsed = JSON.parse(stdout) as {
      streams: Array<{ width: number; height: number; duration: string; avg_frame_rate: string }>;
    };
    const v = parsed.streams[0]!;
    expect(v.width).toBe(1080);
    expect(v.height).toBe(1920);
    expect(v.avg_frame_rate).toBe('30/1');
    expect(Math.abs(Number(v.duration) - 3)).toBeLessThan(0.05);
  }, 30000);
});
