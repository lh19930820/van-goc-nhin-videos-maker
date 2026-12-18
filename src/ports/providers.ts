import { ErrorCategory } from '../domain/schemas.js';

export class ProviderError extends Error {
  constructor(
    public readonly category: ErrorCategory,
    public readonly provider: string,
    message: string,
    public readonly cause?: unknown,
    public readonly retryAfterMs?: number
  ) {
    super(`[${provider}][${category}] ${message}`);
    this.name = 'ProviderError';
  }
}

export interface ProviderCapabilities {
  readonly supportsReferenceImage?: boolean;
  readonly supportsWordTimestamps?: boolean;
  readonly supportsSeed?: boolean;
}

export interface RetryPolicy {
  readonly maxRetries: number;
  readonly timeoutMs: number;
  readonly backoffMs: number;
}

export interface LlmProvider {
  readonly name: string;
  readonly capabilities: ProviderCapabilities;
  generateStructured<T>(input: { prompt: string; schemaName: string; policy?: RetryPolicy }): Promise<T>;
}

export interface ImageGenerationProvider {
  readonly name: string;
  readonly capabilities: ProviderCapabilities;
  generateSceneImage(input: {
    prompt: string;
    referenceImagePath: string;
    aspectRatio: '16:9';
    idempotencyKey: string;
    policy?: RetryPolicy;
  }): Promise<{ assetPath: string; width: number; height: number; modelVersion: string }>;
}

export interface ImageToVideoProvider {
  readonly name: string;
  readonly capabilities: ProviderCapabilities;
  animateImage(input: {
    imagePath: string;
    motionPrompt: string;
    durationSeconds: number;
  }): Promise<{ clipPath: string; durationSeconds: number }>;
}

export interface Rig2DAnimationEngine {
  readonly name: string;
  renderClip(input: {
    rigConfigJson: string;
    durationSeconds: number;
    fps: 30;
    width: number;
    height: number;
  }): Promise<{ clipPath: string; durationSeconds: number }>;
}

export interface TtsProvider {
  readonly name: string;
  readonly capabilities: ProviderCapabilities;
  synthesize(input: {
    text: string;
    voiceId: string;
    rate: string;
    outputPath: string;
    policy?: RetryPolicy;
  }): Promise<{ filePath: string; durationSeconds: number; checksum: string }>;
}

export interface SpeechAlignmentProvider {
  readonly name: string;
  readonly capabilities: ProviderCapabilities;
  align(input: {
    audioPath: string;
    expectedText: string;
  }): Promise<
    Array<{
      startMs: number;
      endMs: number;
      text: string;
      words?: Array<{ word: string; startMs: number; endMs: number; confidence?: number }>;
    }>
  >;
}

export interface MusicLibraryProvider {
  readonly name: string;
  selectTrack(input: { mood: string; requireCommercialLicense: boolean }): Promise<{
    filePath: string;
    licenseMetadataJson: string;
  } | null>;
}

export interface VideoComposer {
  readonly name: string;
  compose(input: {
    sceneClipPaths: readonly string[];
    voicePath: string;
    subtitlesSrtPath: string;
    musicPath?: string;
    title: string;
    outputPath: string;
  }): Promise<{ filePath: string; durationSeconds: number }>;
}

export interface StorageProvider {
  readonly name: string;
  exists(path: string): Promise<boolean>;
  promoteTempToFinal(tempPath: string, finalPath: string): Promise<void>;
}
