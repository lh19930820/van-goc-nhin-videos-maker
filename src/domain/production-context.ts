import { LOCKED_VGN_VOICE, SpeechAlignmentResult } from './audio-schemas.js';
import { HookTitle } from './hook-title-schemas.js';
import { MusicMood } from './music-schemas.js';
import { EditorialStyle, ScriptContent, TopicInput } from './script-schemas.js';
import { Storyboard, StoryCharacterProfile } from './storyboard-schemas.js';

export interface DynamicVoiceProfile {
  voiceId: string;
  rate: string;
  styleReason: string;
}

export interface SceneTimingEntry {
  sceneIndex: number;
  startTime: number;
  endTime: number;
  durationS: number;
  sourceSegmentIndexes: number[];
}

export interface VideoProductionContext {
  jobId: string;
  scriptVersionId: string;
  topicInput: TopicInput;
  editorialStyle: EditorialStyle;
  targetAudience: { primaryAgeGroup: string; secondary?: string };
  approvedScript: ScriptContent;
  estimatedDurationS: number;
  visualStyle?: string;
  characterProfiles?: StoryCharacterProfile[];
  scenePlan?: Storyboard;
  generatedImages?: Array<{ sceneIndex: number; filePath: string }>;
  voiceProfile?: DynamicVoiceProfile;
  actualVoiceDurationS?: number;
  speechAlignment?: SpeechAlignmentResult;
  hookTitle?: HookTitle;
  sceneTimings?: SceneTimingEntry[];
  resolvedMood: MusicMood;
}

/**
 * Resolves the effective EditorialStyle from the approved script, falling back
 * to DEEP_THOUGHT when an older script omits editorialStyle.
 */
export function resolveEditorialStyle(script: ScriptContent): EditorialStyle {
  if (script.editorialStyle) return script.editorialStyle;
  const tone = script.tone.toLowerCase();
  if (tone.includes('emotion') || tone.includes('heart') || tone.includes('touching')) {
    return 'EMOTIONAL';
  }
  if (tone.includes('surpris') || tone.includes('discuss') || tone.includes('paradox')) {
    return 'SURPRISING';
  }
  return 'DEEP_THOUGHT';
}

/**
 * Derives background music mood from the approved script's suggestedMood or
 * editorialStyle, respecting explicit caller mood only as a fallback.
 */
export function deriveMoodFromScript(script: ScriptContent, fallbackMood: MusicMood): MusicMood {
  if (script.suggestedMood) return script.suggestedMood;
  const style = resolveEditorialStyle(script);
  if (style === 'EMOTIONAL') return 'EMOTIONAL';
  if (style === 'SURPRISING') return 'TENSE';
  return fallbackMood ?? 'REFLECTIVE';
}

/**
 * Selects a content-driven speaking rate & voice profile suited to the story's
 * editorial style while respecting an explicit user-selected voiceId.
 */
export function deriveVoiceProfileForStyle(
  style: EditorialStyle,
  userVoiceId?: string,
): DynamicVoiceProfile {
  const voiceId = userVoiceId?.trim() || LOCKED_VGN_VOICE.voiceId;
  if (style === 'EMOTIONAL') {
    return {
      voiceId,
      rate: '+5%',
      styleReason: 'Emotional & Heart-Touching: nhịp đọc chậm rãi, có độ lắng (+5%).',
    };
  }
  if (style === 'SURPRISING') {
    return {
      voiceId,
      rate: '+12%',
      styleReason: 'Surprising & Discussion-Provoking: nhịp đọc dứt khoát, giữ nhịp nhanh (+12%).',
    };
  }
  return {
    voiceId,
    rate: LOCKED_VGN_VOICE.rate,
    styleReason: `Deep & Thought-Provoking: nhịp đọc suy ngẫm cân bằng (${LOCKED_VGN_VOICE.rate}).`,
  };
}

/**
 * Computes contiguous scene durations strictly from actual speech alignment timestamps
 * and total narrationDurationS so visuals match spoken narration without end-frame freeze.
 */
export function computeSpeechDrivenSceneTimings(
  storyboard: Storyboard,
  alignment: SpeechAlignmentResult,
  narrationDurationS: number,
): SceneTimingEntry[] {
  const scenes = [...storyboard.scenes].sort((a, b) => a.sceneIndex - b.sceneIndex);
  if (scenes.length === 0 || narrationDurationS <= 0) return [];

  const segByIndex = new Map(alignment.segments.map((s) => [s.segmentIndex, s]));

  // Sum estimatedDurationSeconds of all scenes sharing a segmentIndex so multi-beat splits
  // divide that segment's actual spoken span proportionally.
  const estSumBySeg = new Map<number, number>();
  for (const sc of scenes) {
    for (const segIdx of sc.sourceSegmentIndexes) {
      estSumBySeg.set(segIdx, (estSumBySeg.get(segIdx) ?? 0) + Math.max(0.5, sc.estimatedDurationSeconds));
    }
  }

  const rawWeights = scenes.map((sc) => {
    let actualSpan = 0;
    for (const segIdx of sc.sourceSegmentIndexes) {
      const aligned = segByIndex.get(segIdx);
      if (aligned) {
        const segDur = Math.max(0.4, aligned.endTime - aligned.startTime);
        const totalEstForSeg = Math.max(0.5, estSumBySeg.get(segIdx) ?? sc.estimatedDurationSeconds);
        const share = Math.min(1, Math.max(0.5, sc.estimatedDurationSeconds) / totalEstForSeg);
        actualSpan += segDur * share;
      }
    }
    return actualSpan > 0 ? actualSpan : Math.max(0.8, sc.estimatedDurationSeconds);
  });

  const weightSum = rawWeights.reduce((a, b) => a + b, 0) || 1;
  const entries: SceneTimingEntry[] = [];
  let cursor = 0;

  for (let i = 0; i < scenes.length; i++) {
    const sc = scenes[i]!;
    const isLast = i === scenes.length - 1;
    const rawDur = isLast
      ? Math.max(0.5, Number((narrationDurationS - cursor).toFixed(3)))
      : Math.max(0.8, Number(((rawWeights[i]! / weightSum) * narrationDurationS).toFixed(3)));
    const startTime = Number(cursor.toFixed(3));
    const endTime = isLast ? Number(narrationDurationS.toFixed(3)) : Number((cursor + rawDur).toFixed(3));
    cursor = endTime;
    entries.push({
      sceneIndex: sc.sceneIndex,
      startTime,
      endTime,
      durationS: Math.max(0.5, Number((endTime - startTime).toFixed(3))),
      sourceSegmentIndexes: sc.sourceSegmentIndexes,
    });
  }

  return entries;
}
