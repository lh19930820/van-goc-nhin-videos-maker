import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GeminiNativeImageAdapter } from '../src/adapters/image-provider.js';
import { createDefaultProductionProviders } from '../src/services/pipeline-worker.js';

describe('GeminiNativeImageAdapter', () => {
  let tempDir: string;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'vgn-gemini-img-'));
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore transient lock
    }
  });

  it('throws AUTH_OR_CONFIG_ERROR when IMAGE_API_KEY is missing', async () => {
    const prevKey = process.env.IMAGE_API_KEY;
    delete process.env.IMAGE_API_KEY;
    try {
      const adapter = new GeminiNativeImageAdapter({ apiKey: '' });
      await expect(
        adapter.generateSceneImage({
          prompt: 'test',
          referenceImagePath: 'nonexistent.jpg',
          aspectRatio: '16:9',
          idempotencyKey: 'k-missing',
        }),
      ).rejects.toThrow(/AUTH_OR_CONFIG_ERROR/);
    } finally {
      if (prevKey !== undefined) process.env.IMAGE_API_KEY = prevKey;
    }
  });

  it('calls Gemini native :generateContent, attaches Stickman reference inlineData, decodes base64 bytes, and maps 429', async () => {
    const sampleScene = join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test', 'scene-01.jpg');
    const charRef = join(process.cwd(), 'assets', 'characters', 'official', 'reference', 'official-character-reference.jpg');
    expect(existsSync(sampleScene)).toBe(true);
    expect(existsSync(charRef)).toBe(true);
    const sampleB64 = readFileSync(sampleScene).toString('base64');

    let capturedUrl = '';
    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ inlineData: { mimeType: 'image/jpeg', data: sampleB64 } }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const adapter = new GeminiNativeImageAdapter({
      apiKey: 'test-key',
      model: 'gemini-3.1-flash-image',
      outputDir: tempDir,
    });

    const out = await adapter.generateSceneImage({
      prompt: 'Stickman thinking at desk',
      referenceImagePath: charRef,
      aspectRatio: '16:9',
      idempotencyKey: 'scene-01-test',
    });

    expect(capturedUrl).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent');
    const parts = ((capturedBody.contents as Array<{ parts: unknown[] }>)[0]!).parts;
    expect(parts.length).toBe(2); // inlineData reference + text prompt
    expect(existsSync(out.assetPath)).toBe(true);
    expect(out.width).toBeGreaterThan(0);
    expect(out.height).toBeGreaterThan(0);
    expect(out.modelVersion).toBe('gemini-3.1-flash-image');

    globalThis.fetch = vi.fn(async () => new Response('quota exceeded', { status: 429 })) as unknown as typeof fetch;
    await expect(
      adapter.generateSceneImage({
        prompt: 'test',
        referenceImagePath: charRef,
        aspectRatio: '16:9',
        idempotencyKey: 'k-429',
      }),
    ).rejects.toThrow(/RATE_LIMITED_429/);
  });

  it('selects GeminiNativeImageAdapter in createDefaultProductionProviders when IMAGE_MODEL starts with gemini-', () => {
    const prevModel = process.env.IMAGE_MODEL;
    process.env.IMAGE_MODEL = 'gemini-3.1-flash-image';
    try {
      const providers = createDefaultProductionProviders();
      expect(providers.imageGen.name).toBe('gemini-native-image');
    } finally {
      if (prevModel !== undefined) process.env.IMAGE_MODEL = prevModel;
      else delete process.env.IMAGE_MODEL;
    }
  });
});
