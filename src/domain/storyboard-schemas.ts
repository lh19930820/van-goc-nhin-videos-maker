import { z } from 'zod';
import { AnimationModeSchema } from './schemas.js';

export const AnimationActionIdSchema = z.enum([
  'idle_breathing',
  'walking',
  'running',
  'sitting',
  'pointing',
  'head_nod',
  'head_turn',
  'bowing',
  'thinking',
  'disappointed'
]);
export type AnimationActionId = z.infer<typeof AnimationActionIdSchema>;

export const StoryCharacterProfileSchema = z.object({
  characterId: z.string().min(1),
  name: z.string().min(1),
  role: z.enum(['main', 'supporting']).default('main'),
  ageGender: z.string().min(1),
  facialFeatures: z.string().min(1),
  hairstyle: z.string().min(1),
  clothing: z.string().min(1),
  bodyProportions: z.string().min(1),
  distinctiveFeatures: z.string().optional(),
  renderingStyle: z.string().min(1),
});
export type StoryCharacterProfile = z.infer<typeof StoryCharacterProfileSchema>;

export const CharacterProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  referenceImagePath: z.string().min(1),
  styleSummary: z.string().min(1)
});
export type CharacterProfile = z.infer<typeof CharacterProfileSchema>;

export const DEFAULT_DYNAMIC_CHARACTER_PROFILE: CharacterProfile = {
  id: 'dynamic-story-cast',
  name: 'Dynamic Story Cast',
  referenceImagePath: '',
  styleSummary:
    'Content-driven character design and cohesive visual style determined by the approved Vietnamese script',
};

export const OFFICIAL_CONCEPT_A_PROFILE: CharacterProfile = {
  id: 'concept-a-official-v1',
  name: 'Stickman Concept A',
  referenceImagePath: 'assets/characters/official/reference/official-character-reference.jpg',
  styleSummary:
    '2D pure black-and-white minimalist round-head stickman, single black ink line body, mitten hands, flat semi-circle feet, dark charcoal background with subtle warm amber lighting'
};

export const SceneSemanticAnalysisSchema = z.object({
  coreMeaning: z.string().trim().min(3),
  emotionalTone: z.string().trim().min(2),
  visualMetaphor: z.string().trim().optional(),
});
export type SceneSemanticAnalysis = z.infer<typeof SceneSemanticAnalysisSchema>;

export const SemanticVisualSegmentPlanSchema = z.object({
  segmentIndex: z.number().int().nonnegative(),
  coreMeaning: z.string().trim().min(3),
  emotionalTone: z.string().trim().min(2),
  visualMetaphor: z.string().trim().min(2),
  suggestedShotFocus: z.enum(['character_action', 'symbolic_object', 'environment_mood']).default('character_action'),
});
export type SemanticVisualSegmentPlan = z.infer<typeof SemanticVisualSegmentPlanSchema>;

export const SemanticVisualPlanSchema = z.object({
  segments: z.array(SemanticVisualSegmentPlanSchema).min(1),
});
export type SemanticVisualPlan = z.infer<typeof SemanticVisualPlanSchema>;

export const StoryboardSceneSchema = z.object({
  sceneIndex: z.number().int().nonnegative(),
  title: z.string().trim().min(1),
  purpose: z.string().trim().min(1),
  dialogueText: z.string().trim().min(1),
  sourceSegmentIndexes: z.array(z.number().int().nonnegative()).min(1),
  estimatedDurationSeconds: z.number().finite().positive(),
  semanticAnalysis: SceneSemanticAnalysisSchema.optional(),
  visualDescription: z.string().trim().min(5),
  characterAction: AnimationActionIdSchema,
  characterExpression: z.string().trim().min(1),
  cameraDirection: z.string().trim().min(1),
  backgroundDescription: z.string().trim().min(3),
  lightingDescription: z.string().trim().min(3),
  characterIds: z.array(z.string()).optional(),
  requiresCharacter: z.boolean().optional(),
  visualStyle: z.string().trim().optional(),
  animationMode: AnimationModeSchema.default('2D_RIG'),
  animationPrompt: z.string().trim().min(3),
  transitionToNext: z.string().trim().min(1),
  continuityNotes: z.string().trim().min(1)
});
export type StoryboardScene = z.infer<typeof StoryboardSceneSchema>;

export const StoryboardSchema = z.object({
  storyboardVersion: z.number().int().positive(),
  jobId: z.string().min(1),
  scriptVersionId: z.string().min(1),
  characterProfileId: z.string().min(1),
  visualStyle: z.string().trim().optional(),
  characterProfiles: z.array(StoryCharacterProfileSchema).optional(),
  totalScenes: z.number().int().min(2).max(20),
  estimatedDurationSeconds: z.number().finite().positive(),
  scenes: z.array(StoryboardSceneSchema).min(2).max(20)
});
export type Storyboard = z.infer<typeof StoryboardSchema>;
