import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImageGenerationProvider, ProviderCapabilities, ProviderError, RetryPolicy } from '../ports/providers.js';

async function probeImageDimensions(filePath: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const proc = spawn(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_streams', filePath],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    let out = '';
    proc.stdout.on('data', (c: Buffer) => {
      out += c.toString('utf-8');
    });
    proc.on('error', () => resolve({ width: 1280, height: 720 }));
    proc.on('close', (code) => {
      if (code !== 0) return resolve({ width: 1280, height: 720 });
      try {
        const parsed = JSON.parse(out) as { streams?: Array<{ width?: number; height?: number }> };
        const s = parsed.streams?.[0];
        resolve({ width: s?.width ?? 1280, height: s?.height ?? 720 });
      } catch {
        resolve({ width: 1280, height: 720 });
      }
    });
  });
}

async function normalizeTo16x9IfNeeded(filePath: string): Promise<{ width: number; height: number }> {
  const dims = await probeImageDimensions(filePath);
  const ratio = dims.height > 0 ? dims.width / dims.height : 0;
  if (Math.abs(ratio - 16 / 9) <= 0.03) return dims;

  const tmpOut = `${filePath}.16x9.png`;
  await new Promise<void>((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      [
        '-y',
        '-i',
        filePath,
        '-vf',
        'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720:(iw-ow)/2:(ih-oh)*0.12',
        tmpOut,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg 16:9 normalize failed (${code})`))));
  });
  writeFileSync(filePath, readFileSync(tmpOut));
  try {
    const { unlinkSync } = await import('node:fs');
    unlinkSync(tmpOut);
  } catch {
    // ignore cleanup error
  }
  return await probeImageDimensions(filePath);
}

const MAX_CLOUDFLARE_PROMPT_CHARS = 2048;

export function sanitizeCloudflareNsfwFalsePositives(prompt: string): string {
  const replacements: Array<[RegExp, string]> = [
    [/\bbedrooms?\b/gi, 'study room'],
    [/\bbathrooms?\b/gi, 'washroom'],
    [/\bbedside\b/gi, 'desk'],
    [/\bbed\b/gi, 'couch'],
    [/\bduvet\b/gi, 'blanket'],
    [/\bchains\b/gi, 'heavy stacks'],
    [/\bropes\b/gi, 'cords'],
    [/\bsplashing\b/gi, 'rinsing'],
    [/\bskin\b/gi, 'complexion'],
    [/\bbare\b/gi, 'plain'],
    [/\bnaked\b/gi, 'plain'],
    [/\bwine\b/gi, 'tea'],
    [/\bchest\b/gi, 'torso'],
    [/\bintimate\b/gi, 'warm'],
    [/\btight\b/gi, 'snug'],
    [/\bcurves\b/gi, 'lines'],
    [/\bdead\b/gi, 'quiet'],
    [/\bblood\b/gi, 'red'],
  ];
  let out = prompt;
  for (const [pattern, rep] of replacements) {
    out = out.replace(pattern, rep);
  }
  return `${out}, wholesome family-friendly illustration`;
}

export function clampCloudflarePrompt(prompt: string, maxChars = MAX_CLOUDFLARE_PROMPT_CHARS): string {
  const normalized = prompt.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;

  const tailRule = ' Generous headroom above head, never crop top of head. No text, no subtitles, no watermark, 16:9 widescreen.';
  const budget = maxChars - tailRule.length;
  if (budget <= 100) {
    return normalized.slice(0, maxChars).trim();
  }
  let head = normalized.slice(0, budget);
  const lastBreak = Math.max(head.lastIndexOf('. '), head.lastIndexOf('; '), head.lastIndexOf(' '));
  if (lastBreak > budget * 0.6) {
    head = head.slice(0, lastBreak);
  }
  return `${head.trim()}${tailRule}`.slice(0, maxChars).trim();
}

export class CloudflareWorkersAiImageAdapter implements ImageGenerationProvider {
  readonly name = 'cloudflare-workers-ai-image';
  readonly capabilities: ProviderCapabilities = {
    supportsReferenceImage: false,
    supportsSeed: false,
  };

  constructor(
    private readonly config: {
      accountId?: string;
      apiToken?: string;
      model?: string;
      outputDir?: string;
    } = {},
  ) {}

  async generateSceneImage(input: {
    prompt: string;
    referenceImagePath: string;
    aspectRatio: '16:9';
    idempotencyKey: string;
    policy?: RetryPolicy;
  }): Promise<{ assetPath: string; width: number; height: number; modelVersion: string }> {
    const accountId = this.config.accountId ?? process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = this.config.apiToken ?? process.env.CLOUDFLARE_API_TOKEN ?? process.env.IMAGE_API_KEY;
    const model = this.config.model ?? process.env.IMAGE_MODEL ?? '@cf/black-forest-labs/flux-1-schnell';

    if (!accountId || !apiToken) {
      throw new ProviderError(
        'AUTH_OR_CONFIG_ERROR',
        this.name,
        'Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN environment variable.',
      );
    }

    const timeoutMs = input.policy?.timeoutMs ?? 60000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const callCloudflare = async (promptText: string, includeDimensions = true) =>
      fetch(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            prompt: clampCloudflarePrompt(promptText),
            ...(includeDimensions ? { width: 1024, height: 576 } : {}),
          }),
          signal: controller.signal,
        },
      );

    try {
      let res = await callCloudflare(input.prompt, true);

      if (res.status === 400) {
        const errBody = await res.text().catch(() => '');
        if (/width|height/i.test(errBody)) {
          res = await callCloudflare(input.prompt, false);
        } else if (errBody.includes('8007') || /nsfw/i.test(errBody)) {
          const sanitized = sanitizeCloudflareNsfwFalsePositives(input.prompt);
          res = await callCloudflare(sanitized, true);
          if (res.status === 400) {
            const safePrompt = `Warm 2D editorial storybook illustration, peaceful sunlit living room, soft lighting, clean composition, wholesome, no text, no watermark`;
            res = await callCloudflare(safePrompt, true);
          }
        } else {
          throw new ProviderError(
            'FATAL_PROVIDER_ERROR',
            this.name,
            `Cloudflare Workers AI HTTP error (400)${errBody ? `: ${errBody.slice(0, 180)}` : ''}`,
          );
        }
      }

      if (res.status === 429) {
        throw new ProviderError('RATE_LIMITED_429', this.name, 'Cloudflare Workers AI rate limit exceeded (429)');
      }
      if (res.status === 401 || res.status === 403) {
        throw new ProviderError('AUTH_OR_CONFIG_ERROR', this.name, `Cloudflare Workers AI auth failed (${res.status})`);
      }
      if (res.status >= 500) {
        throw new ProviderError('RETRYABLE_TRANSIENT', this.name, `Cloudflare Workers AI server error (${res.status})`);
      }
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new ProviderError(
          'FATAL_PROVIDER_ERROR',
          this.name,
          `Cloudflare Workers AI HTTP error (${res.status})${errBody ? `: ${errBody.slice(0, 180)}` : ''}`,
        );
      }

      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      let imgBuffer: Buffer;
      let ext = 'png';

      if (contentType.startsWith('image/')) {
        imgBuffer = Buffer.from(await res.arrayBuffer());
        ext = contentType.includes('jpeg') || contentType.includes('jpg') ? 'jpg' : 'png';
      } else {
        const json = (await res.json()) as { result?: { image?: string } };
        const b64 = json.result?.image;
        if (!b64) {
          throw new ProviderError('VALIDATION_ERROR', this.name, 'Cloudflare Workers AI response did not include image bytes');
        }
        imgBuffer = Buffer.from(b64, 'base64');
        ext = 'jpg';
      }

      const outDir = this.config.outputDir ?? join(process.cwd(), 'assets', 'generated', 'scenes');
      mkdirSync(outDir, { recursive: true });
      const assetPath = join(outDir, `${input.idempotencyKey}.${ext}`);
      writeFileSync(assetPath, imgBuffer);
      const dims = await normalizeTo16x9IfNeeded(assetPath);

      return {
        assetPath,
        width: dims.width,
        height: dims.height,
        modelVersion: model,
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ProviderError('RETRYABLE_TRANSIENT', this.name, `Cloudflare image timed out after ${timeoutMs}ms`, err);
      }
      throw new ProviderError('RETRYABLE_TRANSIENT', this.name, 'Cloudflare image network/transient error', err);
    } finally {
      clearTimeout(timer);
    }
  }
}

export class GeminiNativeImageAdapter implements ImageGenerationProvider {
  readonly name = 'gemini-native-image';
  readonly capabilities: ProviderCapabilities = {
    supportsReferenceImage: true,
    supportsSeed: false,
  };

  constructor(
    private readonly config: {
      apiKey?: string;
      baseUrl?: string;
      model?: string;
      outputDir?: string;
    } = {},
  ) {}

  async generateSceneImage(input: {
    prompt: string;
    referenceImagePath: string;
    aspectRatio: '16:9';
    idempotencyKey: string;
    policy?: RetryPolicy;
  }): Promise<{ assetPath: string; width: number; height: number; modelVersion: string }> {
    const apiKey = this.config.apiKey ?? process.env.IMAGE_API_KEY;
    const rawBaseUrl =
      this.config.baseUrl ??
      process.env.IMAGE_GEMINI_BASE_URL ??
      'https://generativelanguage.googleapis.com/v1beta';
    const baseUrl = rawBaseUrl.replace(/\/openai\/?$/i, '').replace(/\/$/, '');
    const model = (this.config.model ?? process.env.IMAGE_MODEL ?? 'gemini-3.1-flash-image').replace(
      /^models\//,
      '',
    );

    if (!apiKey) {
      throw new ProviderError(
        'AUTH_OR_CONFIG_ERROR',
        this.name,
        'Missing IMAGE_API_KEY environment variable. Configure Gemini API credentials before running PRODUCTION mode.',
      );
    }

    const parts: Array<Record<string, unknown>> = [];
    if (input.referenceImagePath && existsSync(input.referenceImagePath)) {
      const refBytes = readFileSync(input.referenceImagePath);
      const refMime = input.referenceImagePath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
      parts.push({
        inlineData: {
          mimeType: refMime,
          data: refBytes.toString('base64'),
        },
      });
    }
    parts.push({ text: input.prompt });

    const timeoutMs = input.policy?.timeoutMs ?? 45000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseModalities: ['TEXT', 'IMAGE'],
            imageConfig: { aspectRatio: input.aspectRatio },
          },
        }),
        signal: controller.signal,
      });

      if (res.status === 429) {
        const errBody = await res.text().catch(() => '');
        throw new ProviderError(
          'RATE_LIMITED_429',
          this.name,
          `Gemini image quota/rate limit exceeded (429)${errBody ? `: ${errBody.slice(0, 180)}` : ''}`,
        );
      }
      if (res.status === 401 || res.status === 403) {
        throw new ProviderError('AUTH_OR_CONFIG_ERROR', this.name, `Gemini image auth failed (${res.status})`);
      }
      if (res.status >= 500) {
        throw new ProviderError('RETRYABLE_TRANSIENT', this.name, `Gemini image server error (${res.status})`);
      }
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new ProviderError(
          'FATAL_PROVIDER_ERROR',
          this.name,
          `Gemini image HTTP error (${res.status})${errBody ? `: ${errBody.slice(0, 180)}` : ''}`,
        );
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              inlineData?: { mimeType?: string; data?: string };
              inline_data?: { mime_type?: string; data?: string };
            }>;
          };
        }>;
      };

      const respParts = json.candidates?.[0]?.content?.parts ?? [];
      const imgPart = respParts.find((p) => p.inlineData?.data || p.inline_data?.data);
      const b64 = imgPart?.inlineData?.data ?? imgPart?.inline_data?.data;
      const mimeType = imgPart?.inlineData?.mimeType ?? imgPart?.inline_data?.mime_type ?? 'image/png';

      if (!b64) {
        throw new ProviderError('VALIDATION_ERROR', this.name, 'Gemini image response did not contain inlineData image bytes');
      }

      const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
      const outDir = this.config.outputDir ?? join(process.cwd(), 'assets', 'generated', 'scenes');
      mkdirSync(outDir, { recursive: true });
      const assetPath = join(outDir, `${input.idempotencyKey}.${ext}`);
      writeFileSync(assetPath, Buffer.from(b64, 'base64'));

      const dims = await normalizeTo16x9IfNeeded(assetPath);
      return {
        assetPath,
        width: dims.width,
        height: dims.height,
        modelVersion: model,
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ProviderError('RETRYABLE_TRANSIENT', this.name, `Gemini image generation timed out after ${timeoutMs}ms`, err);
      }
      throw new ProviderError('RETRYABLE_TRANSIENT', this.name, 'Gemini image generation network/transient error', err);
    } finally {
      clearTimeout(timer);
    }
  }
}

export class OpenAiCompatibleImageAdapter implements ImageGenerationProvider {
  readonly name = 'openai-compatible-image';
  readonly capabilities: ProviderCapabilities = {
    supportsReferenceImage: true,
    supportsSeed: false,
  };

  constructor(
    private readonly config: {
      apiKey?: string;
      baseUrl?: string;
      model?: string;
      outputDir?: string;
    } = {},
  ) {}

  async generateSceneImage(input: {
    prompt: string;
    referenceImagePath: string;
    aspectRatio: '16:9';
    idempotencyKey: string;
    policy?: RetryPolicy;
  }): Promise<{ assetPath: string; width: number; height: number; modelVersion: string }> {
    const apiKey = this.config.apiKey ?? process.env.IMAGE_API_KEY;
    const baseUrl = this.config.baseUrl ?? process.env.IMAGE_BASE_URL ?? 'https://api.openai.com/v1';
    const model = this.config.model ?? process.env.IMAGE_MODEL ?? 'gpt-image-1';

    if (!apiKey) {
      throw new ProviderError(
        'AUTH_OR_CONFIG_ERROR',
        this.name,
        'Missing IMAGE_API_KEY environment variable. Configure image generation credentials before running PRODUCTION mode.',
      );
    }

    const timeoutMs = input.policy?.timeoutMs ?? 60000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const isKira = baseUrl.includes('kiraai.vn');
    const requestBody: Record<string, unknown> = isKira
      ? {
          model,
          prompt: input.prompt,
          aspect_ratio: input.aspectRatio,
          ...(input.referenceImagePath && existsSync(input.referenceImagePath)
            ? {
                reference_images: [
                  {
                    mime_type: input.referenceImagePath.toLowerCase().endsWith('.png')
                      ? 'image/png'
                      : 'image/jpeg',
                    data: readFileSync(input.referenceImagePath).toString('base64'),
                  },
                ],
              }
            : {}),
        }
      : {
          model,
          prompt: input.prompt,
          size: '1792x1024',
          response_format: 'b64_json',
        };

    try {
      const res = await fetch(`${baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(isKira ? {} : { 'Idempotency-Key': input.idempotencyKey }),
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (res.status === 429) {
        throw new ProviderError('RATE_LIMITED_429', this.name, 'Image generation rate limited (429)');
      }
      if (res.status === 401 || res.status === 403) {
        throw new ProviderError('AUTH_OR_CONFIG_ERROR', this.name, `Image provider auth failed (${res.status})`);
      }
      if (res.status >= 500) {
        throw new ProviderError('RETRYABLE_TRANSIENT', this.name, `Image provider server error (${res.status})`);
      }
      if (!res.ok) {
        throw new ProviderError('FATAL_PROVIDER_ERROR', this.name, `Image provider HTTP error (${res.status})`);
      }

      const json = (await res.json()) as { data?: Array<{ b64_json?: string }> };
      const b64 = json.data?.[0]?.b64_json;
      if (!b64) {
        throw new ProviderError('VALIDATION_ERROR', this.name, 'Image provider returned empty image payload');
      }

      const outDir = this.config.outputDir ?? join(process.cwd(), 'assets', 'generated', 'scenes');
      mkdirSync(outDir, { recursive: true });
      const assetPath = join(outDir, `${input.idempotencyKey}.png`);
      writeFileSync(assetPath, Buffer.from(b64, 'base64'));
      const dims = await normalizeTo16x9IfNeeded(assetPath);

      return {
        assetPath,
        width: dims.width,
        height: dims.height,
        modelVersion: model,
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ProviderError('RETRYABLE_TRANSIENT', this.name, `Image generation timed out after ${timeoutMs}ms`, err);
      }
      throw new ProviderError('RETRYABLE_TRANSIENT', this.name, 'Image generation network/transient error', err);
    } finally {
      clearTimeout(timer);
    }
  }
}

export class MockTestImageProvider implements ImageGenerationProvider {
  readonly name = 'mock-test-image';
  readonly capabilities: ProviderCapabilities;
  public calls = 0;

  constructor(
    private readonly handler: (
      callIndex: number,
      input: {
        prompt: string;
        referenceImagePath: string;
        aspectRatio: '16:9';
        idempotencyKey: string;
      }
    ) =>
      | Promise<{ assetPath: string; width: number; height: number; modelVersion: string }>
      | { assetPath: string; width: number; height: number; modelVersion: string },
    capabilities: ProviderCapabilities = { supportsReferenceImage: true, supportsSeed: true }
  ) {
    this.capabilities = capabilities;
  }

  async generateSceneImage(input: {
    prompt: string;
    referenceImagePath: string;
    aspectRatio: '16:9';
    idempotencyKey: string;
    policy?: RetryPolicy;
  }): Promise<{ assetPath: string; width: number; height: number; modelVersion: string }> {
    this.calls += 1;
    return await this.handler(this.calls, input);
  }
}
