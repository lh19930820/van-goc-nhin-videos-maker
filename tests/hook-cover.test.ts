import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ScriptContent } from '../src/domain/script-schemas.js';
import { CoverGenerator } from '../src/engine/cover-generator.js';
import { HookTitleService } from '../src/services/hook-title-service.js';

function makeScript(): ScriptContent {
  return {
    title: 'Im lặng trong mối quan hệ',
    topic: 'Im lặng trong mối quan hệ',
    coreMessage: 'Im lặng kéo dài có thể làm khoảng cách giữa hai người ngày càng lớn.',
    hook: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
    body: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
    ending: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
    estimatedDurationSeconds: 16,
    totalWordCount: 56,
    language: 'vi',
    tone: 'thoughtful-empathetic',
    contentWarnings: [],
    factualClaims: [],
    segments: [
      {
        segmentIndex: 0,
        text: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
        estimatedDurationSeconds: 5,
        purpose: 'HOOK',
      },
      {
        segmentIndex: 1,
        text: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
        estimatedDurationSeconds: 6,
        purpose: 'DEVELOPMENT',
      },
      {
        segmentIndex: 2,
        text: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
        estimatedDurationSeconds: 5,
        purpose: 'ENDING',
      },
    ],
  };
}

describe('Pre-Playback Hook Cover', () => {
  it('generates 1080x1920 cover.png, cover-preview.jpg, and metadata linked to videoVersionId', async () => {
    const hook = new HookTitleService().generateCandidates({
      scriptVersionId: 'sv-7e',
      script: makeScript(),
      preferredStyle: 'CURIOSITY',
    }).recommended;

    const sceneImg = join(
      process.cwd(),
      'assets',
      'experiments',
      'visual-consistency-test',
      'scene-01.jpg',
    );
    const outDir = join(process.cwd(), 'assets', 'experiments', 'phase7e-poc', 'cover');

    const gen = new CoverGenerator();
    const meta = await gen.generate({
      videoVersionId: 'vv-job-7e-final-v2',
      hookTitle: hook,
      sceneImagePath: sceneImg,
      outputDir: outDir,
      brandLabel: 'Vạn Góc Nhìn',
    });

    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1920);
    expect(meta.hookTitleText).toBe(hook.text);
    expect(meta.videoVersionId).toBe('vv-job-7e-final-v2');
    expect(meta.coverPngSha256).toHaveLength(64);
    expect(meta.coverPreviewJpgSha256).toHaveLength(64);
    expect(existsSync(meta.coverPngPath)).toBe(true);
    expect(existsSync(meta.coverPreviewJpgPath)).toBe(true);
    expect(statSync(meta.coverPngPath).size).toBeGreaterThan(10000);
    expect(statSync(meta.coverPreviewJpgPath).size).toBeGreaterThan(5000);
  });

  it('rejects missing scene image cleanly', async () => {
    const hook = new HookTitleService().generateCandidates({
      scriptVersionId: 'sv-7e',
      script: makeScript(),
    }).recommended;

    const gen = new CoverGenerator();
    await expect(
      gen.generate({
        videoVersionId: 'vv-missing',
        hookTitle: hook,
        sceneImagePath: join(process.cwd(), 'nonexistent-scene.jpg'),
        outputDir: join(process.cwd(), 'assets', 'experiments', 'phase7e-poc', 'cover'),
      }),
    ).rejects.toThrow(/Scene image not found/);
  });
});
