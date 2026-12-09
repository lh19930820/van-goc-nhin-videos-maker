import { z } from 'zod';
import { AlignedSegment, SpeechAlignmentResult, SpeechAlignmentResultSchema } from '../domain/audio-schemas.js';
import { HookTitle, HookTitleSchema } from '../domain/hook-title-schemas.js';

export const EmphasisTextOverlaySchema = z
  .object({
    text: z.string().trim().min(1),
    startTime: z.number().finite().nonnegative(),
    endTime: z.number().finite().positive(),
    x: z.number().finite().min(80).max(1000).default(540),
    y: z.number().finite().min(340).max(1390).default(440),
    motion: z.enum(['static', 'fade', 'scroll_left', 'scroll_up']).default('static'),
    speedPxPerSec: z.number().finite().nonnegative().max(400).default(60),
  })
  .refine((v) => v.endTime > v.startTime, {
    message: 'EmphasisTextOverlay endTime must be > startTime',
  });
export type EmphasisTextOverlay = z.infer<typeof EmphasisTextOverlaySchema>;

export interface SubtitleOptions {
  maxCharsPerLine?: number;
  maxLines?: number;
  maxOverlapToleranceS?: number;
  fontSize?: number;
  marginV?: number;
  marginH?: number;
  emphasisOverlays?: EmphasisTextOverlay[];
  hookTitle?: HookTitle;
  persistentHookTitle?: boolean;
  totalDurationS?: number;
}

export interface SubtitleCue {
  index: number;
  startTime: number;
  endTime: number;
  text: string;
  lines: string[];
}

function formatAssTimestamp(seconds: number): string {
  const totalCs = Math.max(0, Math.round(seconds * 100));
  const cs = totalCs % 100;
  const totalS = Math.floor(totalCs / 100);
  const s = totalS % 60;
  const totalM = Math.floor(totalS / 60);
  const m = totalM % 60;
  const h = Math.floor(totalM / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function formatSrtTimestamp(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const ms = totalMs % 1000;
  const totalS = Math.floor(totalMs / 1000);
  const s = totalS % 60;
  const totalM = Math.floor(totalS / 60);
  const m = totalM % 60;
  const h = Math.floor(totalM / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function wrapVietnameseLines(
  text: string,
  maxCharsPerLine = 32,
  maxLines = 2,
): string[] {
  const normalized = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const words = normalized.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) {
    lines.push(current);
  }

  if (lines.length <= maxLines) {
    return lines;
  }

  // Re-balance into maxLines without dropping words
  const balanced: string[] = [];
  const perLine = Math.ceil(words.length / maxLines);
  for (let i = 0; i < maxLines; i++) {
    const slice = words.slice(i * perLine, (i + 1) * perLine);
    if (slice.length > 0) {
      balanced.push(slice.join(' '));
    }
  }
  return balanced;
}

export function splitVietnameseSemanticChunks(cleanText: string, maxCueChars: number): string[] {
  const normalized = cleanText.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= maxCueChars) return [normalized];

  // 1. Split by sentence-ending / clause punctuation first, keeping punctuation attached
  const rawClauses = normalized
    .split(/(?<=[.!?;,])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // 2. Further split long clauses (> maxCueChars) at natural Vietnamese conjunctions
  const conjunctionPattern = /\s+(?=(?:nhưng mà|nhưng|tuy nhiên|vì thế|cho nên|nên|bởi vì|vì|khi mà|khi|còn|rồi|hoặc|mà)\b)/i;
  const subClauses: string[] = [];
  for (const clause of rawClauses) {
    if (clause.length <= maxCueChars) {
      subClauses.push(clause);
      continue;
    }
    const parts = clause
      .split(conjunctionPattern)
      .map((p) => p.trim())
      .filter(Boolean);
    subClauses.push(...parts);
  }

  // 3. Pack sub-clauses greedily into cues <= maxCueChars; split overly long single clause by word
  const chunks: string[] = [];
  let current = '';
  for (const part of subClauses) {
    if (part.length > maxCueChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      let wordAcc = '';
      for (const w of part.split(' ').filter(Boolean)) {
        const next = wordAcc ? `${wordAcc} ${w}` : w;
        if (next.length <= maxCueChars || !wordAcc) {
          wordAcc = next;
        } else {
          chunks.push(wordAcc);
          wordAcc = w;
        }
      }
      if (wordAcc) current = wordAcc;
      continue;
    }

    const combined = current ? `${current} ${part}` : part;
    if (combined.length <= maxCueChars || !current) {
      current = combined;
    } else {
      chunks.push(current);
      current = part;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export class SubtitleGenerator {
  /**
   * Builds validated subtitle cues strictly from SpeechAlignmentResult timestamps.
   * Never estimates timestamps from character counts.
   */
  buildCues(
    alignment: SpeechAlignmentResult,
    options: SubtitleOptions = {},
  ): SubtitleCue[] {
    const parsed = SpeechAlignmentResultSchema.parse(alignment);
    const maxCharsPerLine = options.maxCharsPerLine ?? 32;
    const maxLines = options.maxLines ?? 2;
    const maxOverlapToleranceS = options.maxOverlapToleranceS ?? 0.05;
    const maxCueChars = Math.max(64, maxCharsPerLine * maxLines);

    const cues: SubtitleCue[] = [];
    let prevEnd = 0;

    for (let i = 0; i < parsed.segments.length; i++) {
      const seg: AlignedSegment = parsed.segments[i]!;
      if (seg.startTime < 0 || seg.endTime <= seg.startTime) {
        throw new Error(
          `SubtitleGenerator: Invalid timestamps at segment ${seg.segmentIndex} (${seg.startTime} -> ${seg.endTime})`,
        );
      }
      if (i > 0 && seg.startTime < prevEnd - maxOverlapToleranceS) {
        throw new Error(
          `SubtitleGenerator: Unreasonable timestamp overlap at segment ${seg.segmentIndex} (start ${seg.startTime} < prevEnd ${prevEnd})`,
        );
      }

      const segStart = i > 0 && seg.startTime < prevEnd ? prevEnd : seg.startTime;
      const segEnd = Math.max(segStart + 0.05, seg.endTime);
      prevEnd = segEnd;

      const cleanText = seg.text.normalize('NFC').replace(/\s+/g, ' ').trim();
      const words = cleanText.split(' ').filter(Boolean);

      const shouldSplit = cleanText.length > maxCueChars;

      // Split long segments into semantic 1-2 line cues and align to word timestamps when available.
      if (!shouldSplit || words.length <= 4) {
        const lines = wrapVietnameseLines(cleanText, maxCharsPerLine, maxLines);
        cues.push({
          index: cues.length + 1,
          startTime: segStart,
          endTime: segEnd,
          text: cleanText,
          lines,
        });
      } else {
        const chunks = splitVietnameseSemanticChunks(cleanText, maxCueChars);
        const alignedWords = seg.words;
        const canUseWordTimes =
          Array.isArray(alignedWords) && alignedWords.length >= words.length && alignedWords.length > 0;

        const totalWords = Math.max(1, words.length);
        const totalDur = segEnd - segStart;
        let cursor = segStart;
        let wordOffset = 0;

        for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
          const chunkText = chunks[cIdx]!;
          const chunkWordCount = Math.max(1, chunkText.split(' ').filter(Boolean).length);
          let chunkStart = cursor;
          let chunkEnd =
            cIdx === chunks.length - 1
              ? segEnd
              : Number((cursor + totalDur * (chunkWordCount / totalWords)).toFixed(3));

          if (canUseWordTimes && alignedWords) {
            const firstW = alignedWords[Math.min(wordOffset, alignedWords.length - 1)]!;
            const lastIdx = Math.min(wordOffset + chunkWordCount - 1, alignedWords.length - 1);
            const lastW = alignedWords[lastIdx]!;
            chunkStart = Math.max(cursor, Math.min(segEnd - 0.05, Number(firstW.startTime.toFixed(3))));
            chunkEnd =
              cIdx === chunks.length - 1
                ? segEnd
                : Math.max(chunkStart + 0.05, Math.min(segEnd, Number(lastW.endTime.toFixed(3))));
          }

          wordOffset += chunkWordCount;
          const lines = wrapVietnameseLines(chunkText, maxCharsPerLine, maxLines);
          cues.push({
            index: cues.length + 1,
            startTime: Number(chunkStart.toFixed(3)),
            endTime: Math.max(Number((chunkStart + 0.05).toFixed(3)), chunkEnd),
            text: chunkText,
            lines,
          });
          cursor = Math.max(cursor, chunkEnd);
        }
      }
    }

    return cues;
  }

  /**
   * Generates ASS subtitle content configured for 1080x1920 vertical Reels
   * with safe bottom margin >= 527px (MarginV = 540 default).
   */
  toAss(alignment: SpeechAlignmentResult, options: SubtitleOptions = {}): string {
    const cues = this.buildCues(alignment, options);
    const fontSize = options.fontSize ?? 54;
    const marginV = options.marginV ?? 540;
    const marginH = options.marginH ?? 80;
    const emphasisOverlays = (options.emphasisOverlays ?? []).map((e) =>
      EmphasisTextOverlaySchema.parse(e),
    );
    const hookTitle = options.hookTitle ? HookTitleSchema.parse(options.hookTitle) : null;

    if (marginV < 527) {
      throw new Error(
        `SubtitleGenerator: marginV (${marginV}) violates Facebook Reels safe bottom margin (>= 527px)`,
      );
    }

    const header = [
      '[Script Info]',
      'ScriptType: v4.00+',
      'PlayResX: 1080',
      'PlayResY: 1920',
      'WrapStyle: 2',
      'ScaledBorderAndShadow: yes',
      '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      `Style: Default,Segoe UI,${fontSize},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,4,2,2,${marginH},${marginH},${marginV},1`,
      `Style: Emphasis,Segoe UI,${fontSize + 6},&H0066CCFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,5,${marginH},${marginH},0,1`,
      `Style: HookTitle,Segoe UI,66,&H00FFFFFF,&H000000FF,&H00008CFF,&HB0000000,-1,0,0,0,100,100,0.5,0,1,5,3,5,90,90,0,1`,
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ];

    const events = cues.map((cue) => {
      const start = formatAssTimestamp(cue.startTime);
      const end = formatAssTimestamp(cue.endTime);
      const text = cue.lines.join('\\N');
      return `Dialogue: 0,${start},${end},Default,,0,0,0,,${text}`;
    });

    const emphasisEvents = emphasisOverlays.map((ov) => {
      const start = formatAssTimestamp(ov.startTime);
      const end = formatAssTimestamp(ov.endTime);
      const dur = ov.endTime - ov.startTime;
      const dist = Math.round(ov.speedPxPerSec * dur);
      const safeText = ov.text.normalize('NFC').replace(/\s+/g, ' ').trim();

      let tag = `\\pos(${ov.x},${ov.y})`;
      if (ov.motion === 'fade') {
        tag = `\\pos(${ov.x},${ov.y})\\fad(200,200)`;
      } else if (ov.motion === 'scroll_left') {
        const endX = Math.max(80, ov.x - dist);
        tag = `\\move(${ov.x},${ov.y},${endX},${ov.y})`;
      } else if (ov.motion === 'scroll_up') {
        const endY = Math.max(340, ov.y - dist);
        tag = `\\move(${ov.x},${ov.y},${ov.x},${endY})`;
      }

      return `Dialogue: 1,${start},${end},Emphasis,,0,0,0,,{${tag}}${safeText}`;
    });

    const hookEvents: string[] = [];
    if (hookTitle) {
      const start = formatAssTimestamp(0);
      const lastCueEnd = cues.length > 0 ? cues[cues.length - 1]!.endTime : hookTitle.displayDuration;
      const hookEndS = options.persistentHookTitle
        ? Math.max(options.totalDurationS ?? lastCueEnd, lastCueEnd, hookTitle.displayDuration)
        : hookTitle.displayDuration;
      const end = formatAssTimestamp(hookEndS);
      const lines = wrapVietnameseLines(hookTitle.text, 22, 3);
      const text = lines.join('\\N');
      const { x, y } = hookTitle.position;
      let tag = `\\pos(${x},${y})`;
      if (!options.persistentHookTitle) {
        if (hookTitle.animationPreset === 'fade_in_subtle') {
          tag = `\\pos(${x},${y})\\fad(180,180)`;
        } else if (hookTitle.animationPreset === 'pop_scale_subtle') {
          tag = `\\pos(${x},${y})\\fscx92\\fscy92\\t(0,220,\\fscx100\\fscy100)\\fad(120,150)`;
        } else if (hookTitle.animationPreset === 'slide_up_subtle') {
          tag = `\\move(${x},${y + 20},${x},${y},0,220)\\fad(150,150)`;
        }
      }
      hookEvents.push(`Dialogue: 2,${start},${end},HookTitle,,0,0,0,,{${tag}}${text}`);
    }

    return [...header, ...events, ...emphasisEvents, ...hookEvents, ''].join('\n');
  }

  /**
   * Generates UTF-8 SRT subtitle content from SpeechAlignmentResult.
   */
  toSrt(alignment: SpeechAlignmentResult, options: SubtitleOptions = {}): string {
    const cues = this.buildCues(alignment, options);
    return cues
      .map(
        (cue) =>
          `${cue.index}\n${formatSrtTimestamp(cue.startTime)} --> ${formatSrtTimestamp(cue.endTime)}\n${cue.lines.join('\n')}`,
      )
      .join('\n\n')
      .concat('\n');
  }
}
