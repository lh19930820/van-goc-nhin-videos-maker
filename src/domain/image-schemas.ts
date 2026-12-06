import { z } from 'zod';

export const VGN_IMAGE_PROMPT_VERSION = 'vgn-image-generation-v1.0';

export const ImageVisualReviewStatusSchema = z.enum(['PENDING_HUMAN_REVIEW', 'UNVERIFIABLE']);
export type ImageVisualReviewStatus = z.infer<typeof ImageVisualReviewStatusSchema>;

export const ImageTechnicalValidationSchema = z.object({
  valid: z.boolean(),
  filePath: z.string().min(1),
  format: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  aspectRatio: z.number().positive(),
  fileSizeBytes: z.number().int().positive(),
  checksumSha256: z.string().length(64)
});
export type ImageTechnicalValidation = z.infer<typeof ImageTechnicalValidationSchema>;
