import { countVietnameseWords, ScriptContent, ScriptContentSchema } from './script-schemas.js';

const SUSPECT_VIETNAMESE_TYPOS = ['cằn nhè', 'hạ sạng', 'hoàn toàn vô âm'] as const;
const UNINTENDED_LOANWORD_REGEX = /(?:^|[\s,.;:!?'"“”‘’()\-])(click|check-in|cape)(?=$|[\s,.;:!?'"“”‘’()\-])/iu;
const CLICHE_ENDING_REGEX = /(?:^|[\s,.;:!?])là khi(?=$|[\s,.;:!?])/iu;

function stripQuotedDialogue(text: string): string {
  return text
    .replace(/"[^"]*"/g, ' ')
    .replace(/“[^”]*”/g, ' ')
    .replace(/'[^']*'/g, ' ')
    .replace(/‘[^’]*’/g, ' ');
}

function detectNarratorPovWhiplash(segments: ScriptContent['segments']): string | null {
  const detectedPovs = new Set<string>();

  for (const seg of segments) {
    const prose = stripQuotedDialogue(seg.text).normalize('NFC');
    if (!prose.trim()) continue;

    // Remove compound nouns containing "bạn" before checking 2nd-person pronoun "bạn"
    const withoutFriendNouns = prose.replace(
      /\b(?:tình|người|nhóm|đôi|bạn bè|bạn thân|bạn học|bạn cũ|bạn đồng nghiệp|bạn cùng)\s*bạn\b|\bbạn\s+(?:bè|thân|học|cũ|đồng nghiệp|cùng)\b/giu,
      ' ',
    );
    if (/(?:^|[\s,.;:!?])bạn(?=$|[\s,.;:!?])/iu.test(withoutFriendNouns)) {
      detectedPovs.add('2nd-person ("bạn")');
    }

    // Check 1st-person narrator pronoun ("tôi" or bare "ta", excluding "người ta" and "chúng ta")
    const withoutGroupTa = prose.replace(/\b(?:người|chúng)\s+ta\b/giu, ' ');
    if (/(?:^|[\s,.;:!?])(?:ta|tôi)(?=$|[\s,.;:!?])/iu.test(withoutGroupTa)) {
      detectedPovs.add('1st-person ("ta"/"tôi")');
    }

    // Check explicit 3rd-person protagonist reference
    if (
      /(?:^|[\s,.;:!?])(?:anh ấy|cô ấy|cậu ấy|đứa con|cậu|hắn)(?=$|[\s,.;:!?])/iu.test(prose) ||
      /(?:của|với|nhìn|khiến)\s+(?:Minh|Nam|Lan|Hùng|An|Hoa|Tuấn|Linh|Hương|Long|Trang)(?=$|[\s,.;:!?])/u.test(prose)
    ) {
      detectedPovs.add('3rd-person character');
    }
  }

  if (detectedPovs.size >= 2) {
    return `Narrator perspective shifts across segments (${[...detectedPovs].join(' -> ')}); verify POV consistency.`;
  }
  return null;
}

export type QualityIssueSeverity = 'VALIDATION_ERROR' | 'QUALITY_WARNING';

export interface QualityIssue {
  readonly code: string;
  readonly severity: QualityIssueSeverity;
  readonly message: string;
  readonly location?: string;
  readonly affectedText?: string;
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

    // Phase E2: Advisory Editorial Lint Rules (QUALITY_WARNING only, never blocks or mutates)
    const povWarning = detectNarratorPovWhiplash(data.segments);
    if (povWarning) {
      issues.push({
        code: 'POV_WHIPLASH_WARNING',
        severity: 'QUALITY_WARNING',
        message: povWarning,
        location: 'segments',
      });
    }

    const fullWithTitleLower = `${data.title} ${fullText}`.normalize('NFC').toLowerCase();
    const matchedTypos = SUSPECT_VIETNAMESE_TYPOS.filter((t) => fullWithTitleLower.includes(t));
    if (matchedTypos.length > 0) {
      issues.push({
        code: 'SUSPECT_VIETNAMESE_TYPO_WARNING',
        severity: 'QUALITY_WARNING',
        message: `Possible Vietnamese typo/awkward phrasing detected: ${matchedTypos.join(', ')}.`,
        location: data.title.toLowerCase().includes(matchedTypos[0]!) ? 'title' : 'segments',
        affectedText: matchedTypos.join(', '),
      });
    }

    const titleWordCount = countVietnameseWords(data.title);
    if (titleWordCount > 8) {
      issues.push({
        code: 'HOOK_TITLE_TOO_LONG_WARNING',
        severity: 'QUALITY_WARNING',
        message: `Hook Title has ${titleWordCount} words (> 8 words recommended for 9:16 readability).`,
        location: 'title',
        affectedText: data.title,
      });
    }

    const proseWithoutQuotes = `${data.title} ${data.segments.map((s) => stripQuotedDialogue(s.text)).join(' ')}`;
    const loanMatch = proseWithoutQuotes.match(UNINTENDED_LOANWORD_REGEX);
    if (loanMatch) {
      issues.push({
        code: 'UNINTENDED_LOANWORD_WARNING',
        severity: 'QUALITY_WARNING',
        message: `Detected out-of-context English loanword "${loanMatch[1]}" in Vietnamese narration/title.`,
        location: UNINTENDED_LOANWORD_REGEX.test(data.title) ? 'title' : 'segments',
        affectedText: loanMatch[1],
      });
    }

    const endingSeg = data.segments.find((s) => s.purpose === 'ENDING');
    if (endingSeg && CLICHE_ENDING_REGEX.test(endingSeg.text.normalize('NFC'))) {
      issues.push({
        code: 'CLICHE_ENDING_WARNING',
        severity: 'QUALITY_WARNING',
        message: 'Ending uses formulaic "là khi..." definition phrasing; consider a more evocative closing beat.',
        location: `segments[${endingSeg.segmentIndex}] (ENDING)`,
        affectedText: endingSeg.text,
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
