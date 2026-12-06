import { z } from 'zod';

const HexColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Expected #RRGGBB color');

export const ReelLayoutSchema = z
  .object({
    layoutVersion: z.string().min(1),
    canvas: z.object({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      fps: z.number().int().positive(),
    }),
    backgroundColor: HexColorSchema,
    mainPanel: z.object({
      x: z.number().int().nonnegative(),
      y: z.number().int().nonnegative(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
    imageFit: z.enum(['contain', 'cover']),
    defaultFadeDurationS: z.number().finite().positive(),
  })
  .superRefine((v, ctx) => {
    for (const [name, n] of [
      ['canvas.width', v.canvas.width],
      ['canvas.height', v.canvas.height],
      ['mainPanel.width', v.mainPanel.width],
      ['mainPanel.height', v.mainPanel.height],
    ] as const) {
      if (n % 2 !== 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${name} must be even for yuv420p` });
      }
    }
    if (v.mainPanel.x + v.mainPanel.width > v.canvas.width) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'mainPanel exceeds canvas width' });
    }
    if (v.mainPanel.y + v.mainPanel.height > v.canvas.height) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'mainPanel exceeds canvas height' });
    }
  });
export type ReelLayout = z.infer<typeof ReelLayoutSchema>;

/**
 * Derived from assets/brand/reels-layout-guidelines.md:
 * - Canvas 1080x1920, 30fps, overall background #000000.
 * - Main 16:9 image area 1080x608 at y ≈ 656–1263.
 * Title (y ≈ 339–624) and subtitle (y ≈ 1286–1392) areas are reserved for later phases.
 */
export const VGN_REEL_LAYOUT_V1: ReelLayout = ReelLayoutSchema.parse({
  layoutVersion: 'vgn-reels-layout-v1',
  canvas: { width: 1080, height: 1920, fps: 30 },
  backgroundColor: '#000000',
  mainPanel: { x: 0, y: 656, width: 1080, height: 608 },
  imageFit: 'contain',
  defaultFadeDurationS: 0.3,
});

export function toFfmpegColor(hex: string): string {
  return `0x${hex.replace('#', '').toUpperCase()}`;
}
