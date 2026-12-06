import { ImageGenerationProvider, ProviderCapabilities, RetryPolicy } from '../ports/providers.js';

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
