import { AlignedSegment, SpeechAlignmentResult, SpeechAlignmentResultSchema } from '../domain/audio-schemas.js';

export interface WordCorrectionRecord {
  segmentIndex: number;
  wordIndex: number;
  rawWord: string;
  correctedWord: string;
  confidence?: number;
  reason: 'DIACRITIC_OR_SPELLING_MATCH';
}

export interface TimestampQualityIssue {
  segmentIndex: number;
  wordIndex: number;
  word: string;
  code:
    | 'OUT_OF_AUDIO_BOUNDS'
    | 'NON_MONOTONIC'
    | 'NEGATIVE_OR_ZERO_DURATION'
    | 'SUSPICIOUSLY_SHORT'
    | 'SUSPICIOUSLY_LONG'
    | 'UNEXPECTED_LARGE_GAP';
  message: string;
}

export interface AlignmentQualityReport {
  approvedScript: string;
  rawAsrTranscript: string;
  correctedTranscript: string;
  audioDurationS: number;
  totalRawWords: number;
  totalScriptWords: number;
  matchedWordCount: number;
  missingFromAsr: string[];
  extraInAsr: string[];
  lowConfidenceWords: Array<{ segmentIndex: number; word: string; confidence: number }>;
  corrections: WordCorrectionRecord[];
  timestampIssues: TimestampQualityIssue[];
  timestampValid: boolean;
  correctedAlignment: SpeechAlignmentResult;
}

function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function normalizeToken(token: string): string {
  return token
    .normalize('NFC')
    .replace(/^[.,!?;:"'()\[\]…]+|[.,!?;:"'()\[\]…]+$/g, '')
    .toLowerCase();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0) as number[]);
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost,
      );
    }
  }
  return dp[m]![n]!;
}

function isAcousticallyCompatible(rawWord: string, scriptWord: string): boolean {
  const r = normalizeToken(rawWord);
  const s = normalizeToken(scriptWord);
  if (!r || !s) return false;
  if (r === s) return true;
  if (stripDiacritics(r) === stripDiacritics(s)) return true;
  return levenshtein(stripDiacritics(r), stripDiacritics(s)) <= 1 && Math.abs(r.length - s.length) <= 1;
}

export class AlignmentQualityValidator {
  constructor(private readonly lowConfidenceThreshold = 0.7) {}

  analyzeAndCorrect(
    alignment: SpeechAlignmentResult,
    approvedScript: string,
    audioDurationS: number,
  ): AlignmentQualityReport {
    const parsed = SpeechAlignmentResultSchema.parse(alignment);
    const rawAsrTranscript = parsed.segments.map((s) => s.text.trim()).join(' ').trim();

    const scriptTokens = approvedScript
      .normalize('NFC')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length > 0);

    // Flatten ASR words with segment/word coordinates
    const flatAsr: Array<{
      segIdx: number;
      wordIdx: number;
      rawWord: string;
      startTime: number;
      endTime: number;
      confidence?: number;
    }> = [];

    const timestampIssues: TimestampQualityIssue[] = [];
    const lowConfidenceWords: Array<{ segmentIndex: number; word: string; confidence: number }> = [];

    let prevWordEnd = 0;
    for (const seg of parsed.segments) {
      const words = seg.words ?? [];
      for (let wi = 0; wi < words.length; wi++) {
        const w = words[wi]!;
        const dur = w.endTime - w.startTime;

        if (w.startTime < 0 || w.endTime > audioDurationS + 0.1) {
          timestampIssues.push({
            segmentIndex: seg.segmentIndex,
            wordIndex: wi,
            word: w.word,
            code: 'OUT_OF_AUDIO_BOUNDS',
            message: `Word "${w.word}" (${w.startTime}–${w.endTime}s) exceeds audio duration ${audioDurationS}s`,
          });
        }
        if (dur <= 0) {
          timestampIssues.push({
            segmentIndex: seg.segmentIndex,
            wordIndex: wi,
            word: w.word,
            code: 'NEGATIVE_OR_ZERO_DURATION',
            message: `Word "${w.word}" has non-positive duration ${dur.toFixed(3)}s`,
          });
        } else if (dur < 0.04) {
          timestampIssues.push({
            segmentIndex: seg.segmentIndex,
            wordIndex: wi,
            word: w.word,
            code: 'SUSPICIOUSLY_SHORT',
            message: `Word "${w.word}" duration ${dur.toFixed(3)}s < 0.04s`,
          });
        } else if (dur > 2.0) {
          timestampIssues.push({
            segmentIndex: seg.segmentIndex,
            wordIndex: wi,
            word: w.word,
            code: 'SUSPICIOUSLY_LONG',
            message: `Word "${w.word}" duration ${dur.toFixed(3)}s > 2.0s`,
          });
        }

        if (w.startTime < prevWordEnd - 0.05) {
          timestampIssues.push({
            segmentIndex: seg.segmentIndex,
            wordIndex: wi,
            word: w.word,
            code: 'NON_MONOTONIC',
            message: `Word "${w.word}" startTime (${w.startTime}s) precedes prevWordEnd (${prevWordEnd}s)`,
          });
        }

        if (wi > 0) {
          const prevInSeg = words[wi - 1]!;
          const intraGap = w.startTime - prevInSeg.endTime;
          if (intraGap > 1.5) {
            timestampIssues.push({
              segmentIndex: seg.segmentIndex,
              wordIndex: wi,
              word: w.word,
              code: 'UNEXPECTED_LARGE_GAP',
              message: `Intra-segment gap of ${intraGap.toFixed(2)}s before "${w.word}"`,
            });
          }
        }
        prevWordEnd = w.endTime;

        if (w.confidence !== undefined && w.confidence < this.lowConfidenceThreshold) {
          lowConfidenceWords.push({
            segmentIndex: seg.segmentIndex,
            word: w.word,
            confidence: w.confidence,
          });
        }

        flatAsr.push({
          segIdx: seg.segmentIndex,
          wordIdx: wi,
          rawWord: w.word,
          startTime: w.startTime,
          endTime: w.endTime,
          confidence: w.confidence,
        });
      }
    }

    // DP alignment between flatAsr and scriptTokens
    const m = flatAsr.length;
    const n = scriptTokens.length;
    const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0) as number[]);
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (isAcousticallyCompatible(flatAsr[i - 1]!.rawWord, scriptTokens[j - 1]!)) {
          dp[i]![j] = dp[i - 1]![j - 1]! + 1;
        } else {
          dp[i]![j] = Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
        }
      }
    }

    const matchedPairs = new Map<number, string>();
    const missingFromAsr: string[] = [];
    const extraInAsr: string[] = [];

    let i = m;
    let j = n;
    while (i > 0 || j > 0) {
      if (
        i > 0 &&
        j > 0 &&
        isAcousticallyCompatible(flatAsr[i - 1]!.rawWord, scriptTokens[j - 1]!)
      ) {
        matchedPairs.set(i - 1, scriptTokens[j - 1]!);
        i--;
        j--;
      } else if (j > 0 && (i === 0 || dp[i]![j - 1]! >= dp[i - 1]![j]!)) {
        missingFromAsr.unshift(scriptTokens[j - 1]!);
        j--;
      } else {
        extraInAsr.unshift(flatAsr[i - 1]!.rawWord);
        i--;
      }
    }

    const corrections: WordCorrectionRecord[] = [];
    const correctedSegments: AlignedSegment[] = parsed.segments.map((seg) => ({
      ...seg,
      words: seg.words ? seg.words.map((w) => ({ ...w })) : undefined,
    }));

    let flatIdx = 0;
    for (const seg of correctedSegments) {
      if (!seg.words || seg.words.length === 0) continue;
      const newWordsText: string[] = [];
      for (let wi = 0; wi < seg.words.length; wi++) {
        const w = seg.words[wi]!;
        const scriptWord = matchedPairs.get(flatIdx);
        if (scriptWord && normalizeToken(w.word) !== normalizeToken(scriptWord)) {
          corrections.push({
            segmentIndex: seg.segmentIndex,
            wordIndex: wi,
            rawWord: w.word,
            correctedWord: scriptWord,
            confidence: w.confidence,
            reason: 'DIACRITIC_OR_SPELLING_MATCH',
          });
          w.word = scriptWord;
        }
        newWordsText.push(w.word);
        flatIdx++;
      }
      seg.text = newWordsText.join(' ');
    }

    const correctedTranscript = correctedSegments.map((s) => s.text.trim()).join(' ').trim();
    const timestampValid = !timestampIssues.some(
      (iss) =>
        iss.code === 'OUT_OF_AUDIO_BOUNDS' ||
        iss.code === 'NON_MONOTONIC' ||
        iss.code === 'NEGATIVE_OR_ZERO_DURATION',
    );

    return {
      approvedScript,
      rawAsrTranscript,
      correctedTranscript,
      audioDurationS,
      totalRawWords: flatAsr.length,
      totalScriptWords: scriptTokens.length,
      matchedWordCount: matchedPairs.size,
      missingFromAsr,
      extraInAsr,
      lowConfidenceWords,
      corrections,
      timestampIssues,
      timestampValid,
      correctedAlignment: {
        ...parsed,
        segments: correctedSegments,
      },
    };
  }
}
