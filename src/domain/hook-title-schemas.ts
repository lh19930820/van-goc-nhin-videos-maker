import { z } from 'zod';

export const HookTitleStyleSchema = z.enum([
  'CURIOSITY',
  'SHOCK',
  'CONTRAST',
  'EMOTIONAL',
  'CONTROVERSIAL',
]);
export type HookTitleStyle = z.infer<typeof HookTitleStyleSchema>;

export const HookTitleAnimationPresetSchema = z.enum([
  'fade_in_subtle',
  'pop_scale_subtle',
  'slide_up_subtle',
  'static',
]);
export type HookTitleAnimationPreset = z.infer<typeof HookTitleAnimationPresetSchema>;

/**
 * Top title zone from assets/brand/reels-layout-guidelines.md:
 * y in [339, 624] keeps Hook Title completely above the 16:9 mainPanel (y = 656..1263)
 * and subtitles (y = 1286..1392), never obscuring Stickman Concept A.
 */
export const HookTitlePositionSchema = z.object({
  x: z.number().finite().min(120).max(960).default(540),
  y: z.number().finite().min(360).max(600).default(480),
});
export type HookTitlePosition = z.infer<typeof HookTitlePositionSchema>;

export const HookTitleSchema = z.object({
  text: z.string().trim().min(3).max(120),
  style: HookTitleStyleSchema,
  displayDuration: z.number().finite().min(0.8).max(1.5).default(1.2),
  lineCount: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  position: HookTitlePositionSchema,
  animationPreset: HookTitleAnimationPresetSchema,
  reasoning: z.string().trim().min(5),
  sourceScriptVersionId: z.string().trim().min(1),
});
export type HookTitle = z.infer<typeof HookTitleSchema>;

export const HookTitleGenerationResultSchema = z
  .object({
    candidates: z.array(HookTitleSchema).min(3).max(5),
    recommendedIndex: z.number().int().nonnegative(),
    recommended: HookTitleSchema,
  })
  .refine((v) => v.recommendedIndex < v.candidates.length, {
    message: 'recommendedIndex must be within candidates bounds',
  });
export type HookTitleGenerationResult = z.infer<typeof HookTitleGenerationResultSchema>;
