import { ScriptContent } from './script-schemas.js';
import { Storyboard, StoryboardSchema } from './storyboard-schemas.js';

export type StoryboardIssueSeverity = 'VALIDATION_ERROR' | 'QUALITY_WARNING';

export interface StoryboardQualityIssue {
  readonly code: string;
  readonly severity: StoryboardIssueSeverity;
  readonly message: string;
}

export type StoryboardQualityStatus = 'QUALITY_PASS' | 'QUALITY_WARNING' | 'VALIDATION_ERROR';

export interface StoryboardQualityReport {
  readonly status: StoryboardQualityStatus;
  readonly issues: readonly StoryboardQualityIssue[];
}

function normalizeText(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export class StoryboardQualityValidator {
  validate(storyboard: Storyboard, script: ScriptContent): StoryboardQualityReport {
    const parsed = StoryboardSchema.safeParse(storyboard);
    if (!parsed.success) {
      return {
        status: 'VALIDATION_ERROR',
        issues: parsed.error.issues.map((i) => ({
          code: 'SCHEMA_INVALID',
          severity: 'VALIDATION_ERROR' as const,
          message: i.message
        }))
      };
    }

    const issues: StoryboardQualityIssue[] = [];
    const data = parsed.data;

    if (data.totalScenes !== data.scenes.length) {
      issues.push({
        code: 'TOTAL_SCENES_MISMATCH',
        severity: 'VALIDATION_ERROR',
        message: `totalScenes (${data.totalScenes}) does not match scenes.length (${data.scenes.length}).`
      });
    }

    for (let i = 0; i < data.scenes.length; i++) {
      if (data.scenes[i]?.sceneIndex !== i) {
        issues.push({
          code: 'SCENE_INDEX_INVALID',
          severity: 'VALIDATION_ERROR',
          message: `scenes[${i}].sceneIndex must be ${i}.`
        });
      }
    }

    const mappedSegments: number[] = [];
    for (const scene of data.scenes) {
      for (const segIdx of scene.sourceSegmentIndexes) {
        mappedSegments.push(segIdx);
      }
      if (scene.animationMode === 'AI_I2V') {
        issues.push({
          code: 'AI_I2V_BLOCKED_WARNING',
          severity: 'QUALITY_WARNING',
          message: `Scene ${scene.sceneIndex} uses AI_I2V which is currently BLOCKED; 2D_RIG is recommended for MVP.`
        });
      }
    }

    const expectedSegments = script.segments.map((s) => s.segmentIndex);
    const expectedSet = new Set(expectedSegments);
    const coveredSet = new Set<number>();
    let orderValid = true;
    for (let i = 0; i < mappedSegments.length; i++) {
      const segIdx = mappedSegments[i]!;
      if (!expectedSet.has(segIdx)) {
        issues.push({
          code: 'SEGMENT_ORDER_OR_DUPLICATE_ERROR',
          severity: 'VALIDATION_ERROR',
          message: `Storyboard references unknown segmentIndex ${segIdx}.`
        });
        orderValid = false;
        break;
      }
      if (i > 0 && segIdx < mappedSegments[i - 1]!) {
        issues.push({
          code: 'SEGMENT_ORDER_OR_DUPLICATE_ERROR',
          severity: 'VALIDATION_ERROR',
          message: `Segment mapping out of order at position ${i}: ${segIdx} follows ${mappedSegments[i - 1]}.`
        });
        orderValid = false;
        break;
      }
      coveredSet.add(segIdx);
    }

    if (orderValid) {
      const missingSegments = expectedSegments.filter((idx) => !coveredSet.has(idx));
      if (missingSegments.length > 0) {
        issues.push({
          code: 'SEGMENT_MAPPING_COUNT_MISMATCH',
          severity: 'VALIDATION_ERROR',
          message: `Missing mapped script segment(s): ${missingSegments.join(', ')}.`
        });
      }
    }

    const expectedDialogue = normalizeText(script.segments.map((s) => s.text).join(' '));
    const actualDialogue = normalizeText(data.scenes.map((s) => s.dialogueText).join(' '));
    const dedupedParts: string[] = [];
    for (const s of data.scenes) {
      const norm = normalizeText(s.dialogueText);
      if (dedupedParts.length === 0 || dedupedParts[dedupedParts.length - 1] !== norm) {
        dedupedParts.push(norm);
      }
    }
    const dedupedDialogue = normalizeText(dedupedParts.join(' '));
    if (actualDialogue !== expectedDialogue && dedupedDialogue !== expectedDialogue) {
      issues.push({
        code: 'DIALOGUE_MISMATCH',
        severity: 'VALIDATION_ERROR',
        message: 'Storyboard dialogueText does not match approved ScriptVersion dialogue or Vietnamese diacritics.'
      });
    }

    const sceneDurationSum = data.scenes.reduce((acc, s) => acc + s.estimatedDurationSeconds, 0);
    if (Math.abs(sceneDurationSum - script.estimatedDurationSeconds) > 5) {
      issues.push({
        code: 'DURATION_MISMATCH',
        severity: 'QUALITY_WARNING',
        message: `Total scene duration (${sceneDurationSum}s) differs from script (${script.estimatedDurationSeconds}s).`
      });
    }

    const hasError = issues.some((i) => i.severity === 'VALIDATION_ERROR');
    const hasWarning = issues.some((i) => i.severity === 'QUALITY_WARNING');

    return {
      status: hasError ? 'VALIDATION_ERROR' : hasWarning ? 'QUALITY_WARNING' : 'QUALITY_PASS',
      issues
    };
  }
}
