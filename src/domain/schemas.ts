import { z } from 'zod';
import { VoiceIdSchema } from './audio-schemas.js';

export const JobStatusSchema = z.enum([
  'PENDING',
  'RUNNING',
  'QC_RUNNING',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'FAILED',
  'CANCELLED'
]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const SceneStatusSchema = z.enum([
  'PENDING',
  'RUNNING',
  'COMPLETED',
  'FAILED'
]);
export type SceneStatus = z.infer<typeof SceneStatusSchema>;

export const AnimationModeSchema = z.enum(['2D_RIG', 'AI_I2V']);
export type AnimationMode = z.infer<typeof AnimationModeSchema>;

export const QcCheckStatusSchema = z.enum([
  'AUTOMATED_PASS',
  'AUTOMATED_FAIL',
  'WARNING',
  'MANUAL_REVIEW'
]);
export type QcCheckStatus = z.infer<typeof QcCheckStatusSchema>;

export const QcDecisionSchema = z.enum([
  'APPROVED',
  'REJECTED',
  'PENDING_REVIEW'
]);
export type QcDecision = z.infer<typeof QcDecisionSchema>;

export const ErrorCategorySchema = z.enum([
  'RETRYABLE_TRANSIENT',
  'RATE_LIMITED_429',
  'AUTH_OR_CONFIG_ERROR',
  'VALIDATION_ERROR',
  'FATAL_PROVIDER_ERROR'
]);
export type ErrorCategory = z.infer<typeof ErrorCategorySchema>;

export const FanpageConfigInputSchema = z.object({
  slug: z.string().min(2).max(64).regex(/^[a-z0-9-]+$/),
  brandName: z.string().min(1),
  slogan: z.string().min(1),
  characterReferencePath: z.string().min(1),
  styleProfile: z.record(z.unknown()),
  voiceProvider: z.string().min(1),
  voiceId: z.string().min(1),
  voiceRate: z.string().min(1),
  layoutConfig: z.record(z.unknown()),
  musicPolicy: z.record(z.unknown())
});
export type FanpageConfigInput = z.infer<typeof FanpageConfigInputSchema>;

export const CreateReelJobInputSchema = z.object({
  fanpageId: z.string().min(1),
  idempotencyKey: z.string().min(4),
  topic: z.string().trim().min(3, 'Topic must be at least 3 non-whitespace characters'),
  context: z.string().trim().optional(),
  referenceMaterial: z.string().optional(),
  targetDurationSeconds: z.number().finite().min(5).max(180).optional(),
  tone: z.string().trim().optional(),
  targetAudience: z.string().trim().optional(),
  preferredAngle: z.string().trim().optional(),
  coreMessage: z.string().trim().optional(),
  voiceId: VoiceIdSchema.optional(),
});
export type CreateReelJobInput = z.infer<typeof CreateReelJobInputSchema>;

export const InputHashPayloadSchema = z.object({
  prompt: z.string(),
  referenceAssetChecksum: z.string(),
  scriptVersion: z.number().int().positive(),
  styleProfileVersion: z.string().min(1),
  providerModelVersion: z.string().min(1),
  generationParams: z.record(z.unknown()),
  sceneConfig: z.record(z.unknown())
});
export type InputHashPayload = z.infer<typeof InputHashPayloadSchema>;
