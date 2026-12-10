import { describe, expect, it } from 'vitest';
import { clampCloudflarePrompt, sanitizeCloudflareNsfwFalsePositives } from '../src/adapters/image-provider.js';

describe('CloudflareWorkersAiImageAdapter prompt length clamp', () => {
  it('keeps prompts <= 2048 chars intact (modulo whitespace normalization)', () => {
    const shortPrompt = 'Warm 2D editorial storybook illustration, calm morning scene.';
    expect(clampCloudflarePrompt(shortPrompt)).toBe(shortPrompt);
  });

  it('clamps prompts > 2048 chars to <= 2048 chars while preserving no-text/watermark rules', () => {
    const longPrompt = [
      'Visual Style: warm 2D editorial storybook illustration.',
      `[CHARACTER LOCK - c1: ${'long detailed appearance '.repeat(90)}]`,
      `Action: ${'character walking calmly in warm sunlight '.repeat(30)}`,
      'Strict rules: no text, no subtitles, no watermark.',
    ].join(' ');

    expect(longPrompt.length).toBeGreaterThan(2048);
    const clamped = clampCloudflarePrompt(longPrompt);
    expect(clamped.length).toBeLessThanOrEqual(2048);
    expect(clamped).toContain('Generous headroom above head, never crop top of head.');
    expect(clamped).toContain('No text, no subtitles, no watermark, 16:9 widescreen.');
    expect(clamped.startsWith('Visual Style: warm 2D editorial storybook illustration.')).toBe(true);
  });

  it('sanitizes common NSFW false-positive words while keeping scene intent', () => {
    const raw = 'Nam sitting in a dimly lit cramped bedroom, natural skin tone, holding chains.';
    const clean = sanitizeCloudflareNsfwFalsePositives(raw);
    expect(clean).not.toMatch(/\bbedroom\b|\bskin\b|\bchains\b/i);
    expect(clean).toContain('study room');
    expect(clean).toContain('complexion');
    expect(clean).toContain('heavy stacks');
  });
});
