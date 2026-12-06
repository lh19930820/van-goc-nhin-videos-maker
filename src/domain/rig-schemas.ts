import { z } from 'zod';
import { AnimationActionIdSchema } from './storyboard-schemas.js';

export const EasingTypeSchema = z.enum(['linear', 'easeIn', 'easeOut', 'easeInOut']);
export type EasingType = z.infer<typeof EasingTypeSchema>;

export const PartTransformSchema = z.object({
  dx: z.number().finite().default(0),
  dy: z.number().finite().default(0),
  angleDeg: z.number().finite().default(0)
});
export type PartTransform = z.infer<typeof PartTransformSchema>;

export const RigPartSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().min(1).nullable(),
  pivotX: z.number().finite(),
  pivotY: z.number().finite(),
  length: z.number().finite().nonnegative()
});
export type RigPart = z.infer<typeof RigPartSchema>;

export const RigDefinitionSchema = z
  .object({
    rigId: z.string().min(1),
    rigVersion: z.string().min(1),
    characterProfileId: z.string().min(1),
    headRadius: z.number().finite().positive(),
    strokeWidth: z.number().finite().positive(),
    parts: z.array(RigPartSchema).min(1)
  })
  .superRefine((rig, ctx) => {
    const byId = new Map<string, RigPart>();
    for (const p of rig.parts) {
      if (byId.has(p.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate rig part id: ${p.id}` });
      }
      byId.set(p.id, p);
    }
    for (const p of rig.parts) {
      if (p.parentId !== null && !byId.has(p.parentId)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Missing parentId "${p.parentId}" for part "${p.id}"` });
      }
      // Circular hierarchy detection
      const visited = new Set<string>([p.id]);
      let cur: RigPart | undefined = p;
      while (cur && cur.parentId !== null) {
        if (visited.has(cur.parentId)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Circular hierarchy detected at part "${p.id}"` });
          break;
        }
        visited.add(cur.parentId);
        cur = byId.get(cur.parentId);
      }
    }
  });
export type RigDefinition = z.infer<typeof RigDefinitionSchema>;

export const PoseKeyframeSchema = z.object({
  timeSeconds: z.number().finite().nonnegative(),
  easing: EasingTypeSchema.default('easeInOut'),
  transforms: z.record(PartTransformSchema)
});
export type PoseKeyframe = z.infer<typeof PoseKeyframeSchema>;

export const AnimationClipSchema = z
  .object({
    clipId: z.string().min(1),
    clipVersion: z.string().min(1),
    actionId: AnimationActionIdSchema,
    durationSeconds: z.number().finite().positive(),
    loop: z.boolean().default(false),
    keyframes: z.array(PoseKeyframeSchema).min(2)
  })
  .superRefine((clip, ctx) => {
    if (clip.keyframes[0]?.timeSeconds !== 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'First keyframe must be at timeSeconds = 0' });
    }
    const last = clip.keyframes[clip.keyframes.length - 1];
    if (!last || Math.abs(last.timeSeconds - clip.durationSeconds) > 1e-6) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Last keyframe timeSeconds must equal durationSeconds'
      });
    }
    for (let i = 1; i < clip.keyframes.length; i++) {
      if (clip.keyframes[i]!.timeSeconds <= clip.keyframes[i - 1]!.timeSeconds) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Keyframe ${i} timeSeconds must be strictly greater than previous keyframe`
        });
      }
    }
  });
export type AnimationClip = z.infer<typeof AnimationClipSchema>;

export const CONCEPT_A_RIG_DEFINITION: RigDefinition = RigDefinitionSchema.parse({
  rigId: 'concept-a-rig',
  rigVersion: '1.0.0',
  characterProfileId: 'concept-a-official-v1',
  headRadius: 56,
  strokeWidth: 5.5,
  parts: [
    { id: 'root', parentId: null, pivotX: 0, pivotY: 0, length: 0 },
    { id: 'torso', parentId: 'root', pivotX: 0, pivotY: 0, length: 105 },
    { id: 'head', parentId: 'torso', pivotX: 0, pivotY: -105, length: 56 },
    { id: 'leftArm', parentId: 'torso', pivotX: 0, pivotY: -95, length: 82 },
    { id: 'rightArm', parentId: 'torso', pivotX: 0, pivotY: -95, length: 82 },
    { id: 'leftLeg', parentId: 'root', pivotX: 0, pivotY: 0, length: 95 },
    { id: 'rightLeg', parentId: 'root', pivotX: 0, pivotY: 0, length: 95 }
  ]
});
