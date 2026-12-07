import { ScriptContent, ScriptContentSchema } from './script-schemas.js';

export type QualityIssueSeverity = 'VALIDATION_ERROR' | 'QUALITY_WARNING';

export interface QualityIssue {
  readonly code: string;
  readonly severity: QualityIssueSeverity;
  readonly message: string;
}

export type QualityStatus = 'QUALITY_PASS' | 'QUALITY_WARNING' | 'VALIDATION_ERROR';

export interface ScriptQualityReport {
  readonly status: QualityStatus;
  readonly issues: readonly QualityIssue[];
}

export class ScriptQualityValidator {
  validate(content: ScriptContent, targetDurationSeconds?: number): ScriptQualityReport {
    const parsed = ScriptContentSchema.safeParse(content);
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

    const issues: QualityIssue[] = [];
    const data = parsed.data;

    if (!data.segments.some((s) => s.purpose === 'DEVELOPMENT' || s.purpose === 'TURNING_POINT')) {
      issues.push({
        code: 'MISSING_DEVELOPMENT',
        severity: 'QUALITY_WARNING',
        message: 'Script lacks a DEVELOPMENT or TURNING_POINT segment.'
      });
    }

    const segmentSum = data.segments.reduce((acc, s) => acc + s.estimatedDurationSeconds, 0);
    if (Math.abs(segmentSum - data.estimatedDurationSeconds) > 4) {
      issues.push({
        code: 'DURATION_MISMATCH',
        severity: 'QUALITY_WARNING',
        message: `Sum of segment durations (${segmentSum}s) differs from estimatedDurationSeconds (${data.estimatedDurationSeconds}s).`
      });
    }

    if (targetDurationSeconds !== undefined && Math.abs(data.estimatedDurationSeconds - targetDurationSeconds) > 10) {
      issues.push({
        code: 'DURATION_TARGET_DEVIATION',
        severity: 'QUALITY_WARNING',
        message: `Estimated duration (${data.estimatedDurationSeconds}s) deviates significantly from target (${targetDurationSeconds}s).`
      });
    }

    if (data.estimatedDurationSeconds < 5 || data.estimatedDurationSeconds > 180) {
      issues.push({
        code: 'DURATION_OUT_OF_RANGE',
        severity: 'QUALITY_WARNING',
        message: `Estimated duration ${data.estimatedDurationSeconds}s is outside practical 5-180s short-video range.`
      });
    }

    const fullText = data.segments.map((s) => s.text).join(' ');
    const sentences = fullText
      .split(/[.!?]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (sentences.find((s) => s.split(/\s+/).length > 28)) {
      issues.push({
        code: 'SENTENCE_TOO_LONG',
        severity: 'QUALITY_WARNING',
        message: 'Contains a sentence over 28 words, which may be hard to narrate naturally.'
      });
    }

    const normalizedSentences = sentences.map((s) => s.toLowerCase());
    if (new Set(normalizedSentences).size < normalizedSentences.length) {
      issues.push({
        code: 'REPEATED_CONTENT_HEURISTIC',
        severity: 'QUALITY_WARNING',
        message: 'Heuristic check detected duplicate sentence(s); review for unnecessary repetition.'
      });
    }

    if (data.callToAction && data.callToAction.trim().length > 0) {
      issues.push({
        code: 'CTA_PRESENT_WARNING',
        severity: 'QUALITY_WARNING',
        message: 'Script includes a callToAction; verify it feels natural and non-promotional.'
      });
    }

    if (data.factualClaims.length > 0) {
      issues.push({
        code: 'UNVERIFIED_FACTUAL_CLAIMS',
        severity: 'QUALITY_WARNING',
        message: `Contains ${data.factualClaims.length} factual claim(s) requiring human verification.`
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
