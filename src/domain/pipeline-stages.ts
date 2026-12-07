import { z } from 'zod';
import { MusicAssetMetadata } from './music-schemas.js';

export const PipelineStageSchema = z.enum([
  'TOPIC_INPUT',
  'SCRIPT_GENERATION',
  'SCRIPT_QUALITY_VALIDATION',
  'HOOK_TITLE_GENERATION',
  'STORYBOARD_GENERATION',
  'VISUAL_ASSET_GENERATION',
  'CHARACTER_ANIMATION',
  'NARRATION_GENERATION',
  'SPEECH_ALIGNMENT',
  'ALIGNMENT_QUALITY_VALIDATION',
  'SUBTITLE_GENERATION',
  'SCENE_ASSEMBLY',
  'AUDIO_MIXING',
  'FINAL_RENDER',
  'FINAL_QC',
  'COVER_GENERATION',
  'PENDING_REVIEW',
]);
export type PipelineStage = z.infer<typeof PipelineStageSchema>;

export const PIPELINE_STAGE_ORDER: readonly PipelineStage[] = PipelineStageSchema.options;

export const ExecutionModeSchema = z.enum(['MOCK', 'INTERNAL_TEST', 'PRODUCTION']);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

export interface ProviderReadinessDescriptor {
  role: 'LLM' | 'IMAGE_GEN' | 'TTS' | 'SPEECH_ALIGNMENT' | 'MUSIC';
  providerName: string;
  tier: ExecutionMode;
  commercialLicensed: boolean;
  notes: string;
}

export function assertProductionReadiness(
  mode: ExecutionMode,
  providers: ProviderReadinessDescriptor[],
  musicTracks: MusicAssetMetadata[],
): void {
  if (mode !== 'PRODUCTION') return;

  const nonProd = providers.filter(
    (p) =>
      p.tier !== 'PRODUCTION' ||
      !p.commercialLicensed ||
      /^mock[-_]/i.test(p.providerName),
  );
  if (nonProd.length > 0) {
    throw new Error(
      `ProductionReadinessError: Cannot run in PRODUCTION mode with non-production or unlicensed providers: ${nonProd
        .map((p) => `${p.role}=${p.providerName}(${p.tier}, licensed=${p.commercialLicensed})`)
        .join(', ')}`,
    );
  }

  const unverifiedMusic = musicTracks.filter((t) => t.licenseStatus !== 'LICENSED_COMMERCIAL');
  if (unverifiedMusic.length > 0) {
    throw new Error(
      `ProductionReadinessError: Cannot use non-commercial music tracks in PRODUCTION mode: ${unverifiedMusic
        .map((t) => `${t.assetId}(${t.licenseStatus})`)
        .join(', ')}`,
    );
  }
}
