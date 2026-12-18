import { z } from 'zod';

export const SUPPORTED_VOICE_IDS = [
  'vi-VN-NamMinhNeural',
  'vi-VN-HoaiMyNeural',
  'vieneu:Thái Sơn',
  'vieneu:Adam',
] as const;

export const VoiceIdSchema = z.enum(SUPPORTED_VOICE_IDS);
export type VoiceId = z.infer<typeof VoiceIdSchema>;

export const LOCKED_VGN_VOICE = {
  provider: 'edge-tts',
  voiceId: 'vi-VN-NamMinhNeural',
  language: 'vi-VN',
  rate: '+10%',
  licenseStatus: 'INTERNAL_TEST'
} as const;

export const TtsRequestSchema = z.object({
  text: z.string().trim().min(1, 'TTS text cannot be empty'),
  voiceId: z.string().trim().min(1),
  rate: z.string().regex(/^[+-]?\d+%$/, 'Rate must be percentage like 0% or -10%'),
  language: z.literal('vi-VN').default('vi-VN')
});
export type TtsRequest = z.infer<typeof TtsRequestSchema>;

export const AlignmentLevelSchema = z.enum(['WORD_LEVEL', 'SEGMENT_LEVEL']);
export type AlignmentLevel = z.infer<typeof AlignmentLevelSchema>;

export const AlignedWordSchema = z
  .object({
    word: z.string().min(1),
    startTime: z.number().finite().nonnegative(),
    endTime: z.number().finite().positive(),
    confidence: z.number().finite().min(0).max(1).optional()
  })
  .refine((w) => w.endTime > w.startTime, { message: 'word endTime must be > startTime' });
export type AlignedWord = z.infer<typeof AlignedWordSchema>;

export const AlignedSegmentSchema = z
  .object({
    segmentIndex: z.number().int().nonnegative(),
    text: z.string().trim().min(1),
    startTime: z.number().finite().nonnegative(),
    endTime: z.number().finite().positive(),
    confidence: z.number().finite().min(0).max(1).optional(),
    words: z.array(AlignedWordSchema).optional()
  })
  .refine((s) => s.endTime > s.startTime, { message: 'segment endTime must be > startTime' });
export type AlignedSegment = z.infer<typeof AlignedSegmentSchema>;

export const SpeechAlignmentResultSchema = z
  .object({
    audioAssetId: z.string().min(1),
    scriptVersionId: z.string().min(1),
    alignmentProvider: z.string().min(1),
    modelVersion: z.string().min(1),
    alignmentLevel: AlignmentLevelSchema,
    segments: z.array(AlignedSegmentSchema).min(1)
  })
  .superRefine((val, ctx) => {
    for (let i = 0; i < val.segments.length; i++) {
      const seg = val.segments[i]!;
      if (seg.segmentIndex !== i) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `segments[${i}].segmentIndex must be ${i}`
        });
      }
      if (i > 0 && seg.startTime < val.segments[i - 1]!.startTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `segments[${i}].startTime must be >= previous segment startTime`
        });
      }
    }
  });
export type SpeechAlignmentResult = z.infer<typeof SpeechAlignmentResultSchema>;
