import { z } from 'zod';
import { MusicMoodSchema } from './music-schemas.js';

export const EditorialStyleSchema = z.enum(['DEEP_THOUGHT', 'EMOTIONAL', 'SURPRISING']);
export type EditorialStyle = z.infer<typeof EditorialStyleSchema>;

export const ScriptTargetAudienceSchema = z.object({
  primaryAgeGroup: z.enum(['14-18', '19-25', '26-35', '36-50']).default('19-25'),
  secondary: z.string().trim().optional(),
});
export type ScriptTargetAudience = z.infer<typeof ScriptTargetAudienceSchema>;

export const SegmentPurposeSchema = z.enum([
  'HOOK',
  'DEVELOPMENT',
  'TURNING_POINT',
  'ENDING',
  'CTA'
]);
export type SegmentPurpose = z.infer<typeof SegmentPurposeSchema>;

export const ScriptVersionStatusSchema = z.enum(['DRAFT', 'APPROVED', 'REJECTED']);
export type ScriptVersionStatus = z.infer<typeof ScriptVersionStatusSchema>;

export const TopicInputSchema = z.object({
  topic: z.string().trim().min(3, 'Topic must be at least 3 characters'),
  coreMessage: z.string().trim().optional(),
  context: z.string().trim().optional(),
  preferredAngle: z.string().trim().optional(),
  targetAudience: z.string().trim().optional(),
  targetDurationSeconds: z.number().finite().min(5).max(180).optional(),
  tone: z.string().trim().default('thoughtful-empathetic'),
  additionalInstructions: z.string().trim().optional()
});
export type TopicInput = z.infer<typeof TopicInputSchema>;

export const ScriptSegmentSchema = z.object({
  segmentIndex: z.number().int().nonnegative(),
  text: z.string().trim().min(1),
  estimatedDurationSeconds: z.number().finite().min(1).max(20),
  purpose: SegmentPurposeSchema
});
export type ScriptSegment = z.infer<typeof ScriptSegmentSchema>;

export function countVietnameseWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export const ScriptContentSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    topic: z.string().trim().min(3),
    coreMessage: z.string().trim().min(3),
    hook: z.string().trim().min(3),
    body: z.string().trim().min(5),
    ending: z.string().trim().min(3),
    callToAction: z.string().trim().optional(),
    estimatedDurationSeconds: z.number().finite().positive(),
    totalWordCount: z.number().int().positive(),
    language: z.literal('vi'),
    tone: z.string().trim().min(1),
    editorialStyle: EditorialStyleSchema.optional(),
    targetAudience: ScriptTargetAudienceSchema.optional(),
    suggestedMood: MusicMoodSchema.optional(),
    contentWarnings: z.array(z.string()).default([]),
    factualClaims: z.array(z.string()).default([]),
    segments: z.array(ScriptSegmentSchema).min(2)
  })
  .superRefine((val, ctx) => {
    for (let i = 0; i < val.segments.length; i++) {
      if (val.segments[i]?.segmentIndex !== i) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `segments[${i}].segmentIndex must be ${i}`
        });
      }
    }

    if (val.segments[0]?.purpose !== 'HOOK') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'HOOK must be the first segment (index 0)'
      });
    }

    const hookCount = val.segments.filter((s) => s.purpose === 'HOOK').length;
    if (hookCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Script must contain exactly 1 HOOK segment, found ${hookCount}`
      });
    }

    const endingCount = val.segments.filter((s) => s.purpose === 'ENDING').length;
    if (endingCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Script must contain exactly 1 ENDING segment, found ${endingCount}`
      });
    }

    const lastIdx = val.segments.length - 1;
    const ctaIndices = val.segments
      .map((s, idx) => (s.purpose === 'CTA' ? idx : -1))
      .filter((idx) => idx !== -1);

    if (ctaIndices.length > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Script can contain at most 1 CTA segment'
      });
    } else if (ctaIndices.length === 1) {
      if (ctaIndices[0] !== lastIdx || val.segments[lastIdx - 1]?.purpose !== 'ENDING') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'CTA must be the last segment and immediately follow ENDING'
        });
      }
    } else if (val.segments[lastIdx]?.purpose !== 'ENDING') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'ENDING must be the last segment when no CTA is present'
      });
    }

    const actualWords = countVietnameseWords(val.segments.map((s) => s.text).join(' '));
    const tolerance = Math.max(10, Math.round(actualWords * 0.3));
    if (Math.abs(val.totalWordCount - actualWords) > tolerance) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `totalWordCount (${val.totalWordCount}) is inconsistent with actual segment word count (${actualWords})`
      });
    }
  });
export type ScriptContent = z.infer<typeof ScriptContentSchema>;
