import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { MusicAssetMetadata, MusicAssetMetadataSchema } from '../domain/music-schemas.js';

async function validateAudioWithFfmpeg(filePath: string): Promise<{ durationS: number; format: string }> {
  const probe = await new Promise<{ durationS: number; format: string }>((resolve, reject) => {
    const proc = spawn(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (c: Buffer) => {
      stdout += c.toString('utf-8');
    });
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffprobe failed (${code}): ${stderr}`));
      const parsed = JSON.parse(stdout) as {
        streams?: Array<{ codec_type?: string; codec_name?: string; duration?: string }>;
        format?: { duration?: string; format_name?: string };
      };
      const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');
      if (!audioStream) return reject(new Error(`No audio stream in ${filePath}`));
      const dur = Number(parsed.format?.duration ?? audioStream.duration ?? 0);
      if (!Number.isFinite(dur) || dur <= 0) return reject(new Error(`Invalid audio duration: ${dur}`));
      resolve({ durationS: dur, format: audioStream.codec_name ?? parsed.format?.format_name ?? 'unknown' });
    });
  });

  await new Promise<void>((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-v', 'error', '-i', filePath, '-f', 'null', '-'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0 || stderr.trim().length > 0) {
        reject(new Error(`FFmpeg audio decode failed (${code}): ${stderr.trim()}`));
      } else {
        resolve();
      }
    });
  });

  return probe;
}

export class MusicLibraryService {
  private readonly tracks = new Map<string, MusicAssetMetadata>();

  /**
   * Validates a local audio asset with FFprobe, full FFmpeg decoding, and SHA-256,
   * and registers it in the in-memory catalog. Rejects UNVERIFIED copyright status.
   */
  async registerTrack(asset: MusicAssetMetadata): Promise<MusicAssetMetadata> {
    const parsed = MusicAssetMetadataSchema.parse(asset);
    if (parsed.licenseStatus === 'UNVERIFIED') {
      throw new Error(`MusicLibraryService: Refusing UNVERIFIED music asset "${parsed.assetId}"`);
    }
    if (!existsSync(parsed.filePath)) {
      throw new Error(`MusicLibraryService: Audio file not found: ${parsed.filePath}`);
    }
    const st = await stat(parsed.filePath);
    if (st.size === 0) {
      throw new Error(`MusicLibraryService: Audio file is 0 bytes: ${parsed.filePath}`);
    }

    const bytes = await readFile(parsed.filePath);
    const actualSha = createHash('sha256').update(bytes).digest('hex');
    if (actualSha.toLowerCase() !== parsed.sha256.toLowerCase()) {
      throw new Error(
        `MusicLibraryService: SHA-256 mismatch for "${parsed.assetId}" (expected ${parsed.sha256}, got ${actualSha})`,
      );
    }

    await validateAudioWithFfmpeg(parsed.filePath);
    this.tracks.set(parsed.assetId, parsed);
    return parsed;
  }

  listLicensedTracks(options: { allowInternalTest?: boolean } = {}): MusicAssetMetadata[] {
    const allowInternal = options.allowInternalTest ?? false;
    return Array.from(this.tracks.values()).filter(
      (t) =>
        t.licenseStatus === 'LICENSED_COMMERCIAL' ||
        (allowInternal && t.licenseStatus === 'INTERNAL_TEST'),
    );
  }
}
