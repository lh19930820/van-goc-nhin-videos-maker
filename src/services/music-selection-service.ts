import { MusicAssetMetadata, MusicMood } from '../domain/music-schemas.js';
import { ScriptContent, ScriptContentSchema } from '../domain/script-schemas.js';

export interface MusicSelectionInput {
  script: ScriptContent;
  mood: MusicMood;
  videoDurationS: number;
  availableTracks: MusicAssetMetadata[];
  targetMusicVolumeDb?: number;
  fadeInS?: number;
  fadeOutS?: number;
}

export interface MusicSelectionDecision {
  mode: 'NARRATION_WITH_MUSIC' | 'NARRATION_ONLY';
  selectedTrack: MusicAssetMetadata | null;
  reason: string;
  startTimeS: number;
  endTimeS: number;
  fadeInS: number;
  fadeOutS: number;
  targetVolumeDb: number;
}

export class MusicSelectionService {
  /**
   * Deterministically selects a licensed background music track matching the video mood
   * and duration, or falls back cleanly to NARRATION_ONLY when none is available.
   */
  select(input: MusicSelectionInput): MusicSelectionDecision {
    ScriptContentSchema.parse(input.script);
    if (!Number.isFinite(input.videoDurationS) || input.videoDurationS <= 0) {
      throw new Error(`MusicSelectionService: Invalid videoDurationS (${input.videoDurationS})`);
    }

    const licensed = input.availableTracks.filter((t) => t.licenseStatus !== 'UNVERIFIED');
    if (licensed.length === 0) {
      return {
        mode: 'NARRATION_ONLY',
        selectedTrack: null,
        reason: 'No licensed music asset available; using narration-only mode.',
        startTimeS: 0,
        endTimeS: input.videoDurationS,
        fadeInS: 0,
        fadeOutS: 0,
        targetVolumeDb: 0,
      };
    }

    const sorted = [...licensed].sort((a, b) => a.assetId.localeCompare(b.assetId));
    const exactMatch = sorted.find((t) => t.mood === input.mood);
    const reflectiveFallback = sorted.find(
      (t) => t.mood === 'REFLECTIVE' || t.mood === 'CALM',
    );
    const chosen = exactMatch ?? reflectiveFallback ?? sorted[0]!;

    const maxFade = Math.max(0.2, Number((input.videoDurationS * 0.25).toFixed(2)));
    const fadeInS = Math.min(input.fadeInS ?? 1.0, maxFade);
    const fadeOutS = Math.min(input.fadeOutS ?? 1.5, maxFade);
    const targetVolumeDb = input.targetMusicVolumeDb ?? -24;

    const reason = exactMatch
      ? `Exact mood match (${input.mood}) with verified license (${chosen.licenseStatus}).`
      : `Fallback to compatible track (${chosen.mood}) with verified license (${chosen.licenseStatus}) for target mood ${input.mood}.`;

    return {
      mode: 'NARRATION_WITH_MUSIC',
      selectedTrack: chosen,
      reason,
      startTimeS: 0,
      endTimeS: input.videoDurationS,
      fadeInS,
      fadeOutS,
      targetVolumeDb,
    };
  }
}
