import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { toFfmpegColor, VGN_REEL_LAYOUT_V1 } from '../config/reel-layout.js';
import { HookTitle, HookTitleSchema } from '../domain/hook-title-schemas.js';
import { wrapVietnameseLines } from './subtitle-generator.js';

export interface GenerateCoverInput {
  videoVersionId: string;
  hookTitle: HookTitle;
  sceneImagePath: string;
  outputDir: string;
  brandLabel?: string;
}

export interface CoverMetadata {
  videoVersionId: string;
  sourceScriptVersionId: string;
  hookTitleText: string;
  hookTitleStyle: HookTitle['style'];
  width: number;
  height: number;
  coverPngPath: string;
  coverPngBytes: number;
  coverPngSha256: string;
  coverPreviewJpgPath: string;
  coverPreviewJpgBytes: number;
  coverPreviewJpgSha256: string;
  createdAt: string;
}

function escapeFfmpegFilterPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    proc.on('error', (e) => reject(new Error(`ffmpeg cover spawn failed: ${e.message}`)));
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg cover exited ${code}: ${stderr.slice(-500)}`));
    });
  });
}

async function probeDimensions(filePath: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_streams', filePath],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let out = '';
    proc.stdout.on('data', (c: Buffer) => {
      out += c.toString('utf-8');
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffprobe cover failed (${code})`));
      const parsed = JSON.parse(out) as { streams?: Array<{ width?: number; height?: number }> };
      const s = parsed.streams?.[0];
      resolve({ width: s?.width ?? 0, height: s?.height ?? 0 });
    });
  });
}

export class CoverGenerator {
  async generate(input: GenerateCoverInput): Promise<CoverMetadata> {
    const hook = HookTitleSchema.parse(input.hookTitle);
    if (!existsSync(input.sceneImagePath)) {
      throw new Error(`CoverGenerator: Scene image not found: ${input.sceneImagePath}`);
    }

    const width = VGN_REEL_LAYOUT_V1.canvas.width;
    const height = VGN_REEL_LAYOUT_V1.canvas.height;
    const bgColor = toFfmpegColor(VGN_REEL_LAYOUT_V1.backgroundColor);

    await mkdir(input.outputDir, { recursive: true });
    const coverPngPath = join(input.outputDir, 'cover.png');
    const coverPreviewJpgPath = join(input.outputDir, 'cover-preview.jpg');
    const tempAssPath = join(input.outputDir, `.tmp-cover-${Date.now()}.ass`);

    const lines = wrapVietnameseLines(hook.text, 22, 2);
    const assText = lines.join('\\N');
    const { x, y } = hook.position;
    const brandText = (input.brandLabel ?? 'Vạn Góc Nhìn').normalize('NFC').trim();

    const assContent = [
      '[Script Info]',
      'ScriptType: v4.00+',
      `PlayResX: ${width}`,
      `PlayResY: ${height}`,
      'WrapStyle: 2',
      'ScaledBorderAndShadow: yes',
      '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      'Style: CoverHook,Segoe UI,72,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,4,2,5,80,80,0,1',
      'Style: BrandFooter,Segoe UI,36,&H0066CCFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,2,1,2,80,80,550,1',
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      `Dialogue: 2,0:00:00.00,0:00:01.00,CoverHook,,0,0,0,,{\\pos(${x},${y})}${assText}`,
      `Dialogue: 1,0:00:00.00,0:00:01.00,BrandFooter,,0,0,0,,${brandText}`,
      '',
    ].join('\n');

    await writeFile(tempAssPath, assContent, 'utf-8');

    try {
      const vf = [
        `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${bgColor}`,
        `ass='${escapeFfmpegFilterPath(tempAssPath)}'`,
      ].join(',');

      await runFfmpeg([
        '-y',
        '-i',
        input.sceneImagePath,
        '-vf',
        vf,
        '-frames:v',
        '1',
        coverPngPath,
      ]);

      await runFfmpeg([
        '-y',
        '-i',
        coverPngPath,
        '-q:v',
        '3',
        '-frames:v',
        '1',
        coverPreviewJpgPath,
      ]);

      const dims = await probeDimensions(coverPngPath);
      if (dims.width !== width || dims.height !== height) {
        throw new Error(`CoverGenerator: Expected ${width}x${height}, got ${dims.width}x${dims.height}`);
      }

      const pngStat = await stat(coverPngPath);
      const jpgStat = await stat(coverPreviewJpgPath);
      const pngSha = createHash('sha256').update(await readFile(coverPngPath)).digest('hex');
      const jpgSha = createHash('sha256').update(await readFile(coverPreviewJpgPath)).digest('hex');

      const meta: CoverMetadata = {
        videoVersionId: input.videoVersionId,
        sourceScriptVersionId: hook.sourceScriptVersionId,
        hookTitleText: hook.text,
        hookTitleStyle: hook.style,
        width: dims.width,
        height: dims.height,
        coverPngPath,
        coverPngBytes: pngStat.size,
        coverPngSha256: pngSha,
        coverPreviewJpgPath,
        coverPreviewJpgBytes: jpgStat.size,
        coverPreviewJpgSha256: jpgSha,
        createdAt: new Date().toISOString(),
      };

      await writeFile(join(input.outputDir, 'cover-metadata.json'), JSON.stringify(meta, null, 2), 'utf-8');
      return meta;
    } finally {
      await rm(tempAssPath, { force: true }).catch(() => undefined);
    }
  }
}
