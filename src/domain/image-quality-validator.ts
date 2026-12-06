import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { promisify } from 'node:util';
import { ImageTechnicalValidation, ImageVisualReviewStatus } from './image-schemas.js';
import { ProviderError } from '../ports/providers.js';

const execFileAsync = promisify(execFile);

export class ImageQualityValidator {
  async validateTechnical(
    filePath: string,
    options: { expectedChecksum?: string; expectedAspectRatio?: number; tolerance?: number } = {}
  ): Promise<ImageTechnicalValidation> {
    if (!existsSync(filePath)) {
      throw new ProviderError('VALIDATION_ERROR', 'image-validator', `Image file does not exist: ${filePath}`);
    }
    const st = statSync(filePath);
    if (st.size <= 0) {
      throw new ProviderError('VALIDATION_ERROR', 'image-validator', `Image file is empty (0 bytes): ${filePath}`);
    }

    const checksumSha256 = createHash('sha256').update(readFileSync(filePath)).digest('hex');
    if (options.expectedChecksum && checksumSha256 !== options.expectedChecksum) {
      throw new ProviderError(
        'VALIDATION_ERROR',
        'image-validator',
        `Image checksum mismatch: expected ${options.expectedChecksum}, got ${checksumSha256}`
      );
    }

    let probeJson: {
      format?: { format_name?: string };
      streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number }>;
    };
    try {
      const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath
      ]);
      probeJson = JSON.parse(stdout);
    } catch (err) {
      throw new ProviderError('VALIDATION_ERROR', 'image-validator', `ffprobe failed on ${filePath}`, err);
    }

    const videoStream = probeJson.streams?.find((s) => s.codec_type === 'video');
    const width = Number(videoStream?.width ?? 0);
    const height = Number(videoStream?.height ?? 0);
    if (!videoStream || width <= 0 || height <= 0) {
      throw new ProviderError('VALIDATION_ERROR', 'image-validator', `Invalid or undecodable image: ${filePath}`);
    }

    const aspectRatio = width / height;
    if (options.expectedAspectRatio !== undefined) {
      const tol = options.tolerance ?? 0.05;
      if (Math.abs(aspectRatio - options.expectedAspectRatio) > tol) {
        throw new ProviderError(
          'VALIDATION_ERROR',
          'image-validator',
          `Aspect ratio ${aspectRatio.toFixed(3)} deviates from expected ${options.expectedAspectRatio.toFixed(3)}`
        );
      }
    }

    return {
      valid: true,
      filePath,
      format: videoStream.codec_name ?? probeJson.format?.format_name ?? 'unknown',
      width,
      height,
      aspectRatio,
      fileSizeBytes: st.size,
      checksumSha256
    };
  }

  evaluateVisual(): { status: ImageVisualReviewStatus; reason: string } {
    return {
      status: 'PENDING_HUMAN_REVIEW',
      reason: 'Automated AI Visual Reviewer not configured in Phase 7C.1; requires human visual inspection.'
    };
  }
}
