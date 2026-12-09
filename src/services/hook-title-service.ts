import {
  HookTitle,
  HookTitleGenerationResult,
  HookTitleGenerationResultSchema,
  HookTitleSchema,
  HookTitleStyle,
} from '../domain/hook-title-schemas.js';
import { ScriptContent, ScriptContentSchema } from '../domain/script-schemas.js';
import { wrapVietnameseLines } from '../engine/subtitle-generator.js';
import { LlmProvider } from '../ports/providers.js';

export interface GenerateHookTitlesInput {
  scriptVersionId: string;
  script: ScriptContent;
  displayDurationS?: number;
  preferredStyle?: HookTitleStyle;
}

export interface CoverAndVideoHooks {
  coverHookTitle: HookTitle;
  inVideoHookTitle: HookTitle;
  candidates: HookTitle[];
}

function truncateToMaxChars(text: string, maxChars: number): string {
  const clean = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const words = clean.split(' ');
  let acc = '';
  for (const w of words) {
    const next = acc ? `${acc} ${w}` : w;
    if (next.length > maxChars) break;
    acc = next;
  }
  return acc || clean.slice(0, maxChars);
}

function clampToWordRange(text: string, minWords: number, maxWords: number, fallbackTopic: string): string {
  const words = text.normalize('NFC').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length >= minWords && words.length <= maxWords) {
    return words.join(' ');
  }
  if (words.length > maxWords) {
    return words.slice(0, maxWords).join(' ');
  }
  const topicWords = fallbackTopic.normalize('NFC').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const combined = [...words, ...topicWords].slice(0, maxWords);
  return combined.join(' ');
}

function normalizeHookText(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

function extractTopicPhrase(topic: string): string {
  return normalizeHookText(topic);
}

function extractShortHookClause(script: ScriptContent): string {
  const firstSeg = script.segments[0]?.text ?? script.hook;
  const firstClause = firstSeg.split(/[.!?;]/)[0]?.trim() || script.coreMessage;
  return clampToWordRange(firstClause, 5, 8, script.topic);
}

function extractTurningClause(script: ScriptContent): string {
  const turning =
    script.segments.find((s) => s.purpose === 'TURNING_POINT')?.text ??
    script.segments[Math.min(2, script.segments.length - 1)]?.text ??
    script.coreMessage;
  const clause = turning.split(/[.!?;]/)[0]?.trim() || script.coreMessage;
  return truncateToMaxChars(clause, 68);
}

export class HookTitleService {
  /**
   * Generates 5 truthful, script-grounded Vietnamese Hook Title candidates
   * across CURIOSITY, SHOCK, CONTRAST, EMOTIONAL, and CONTROVERSIAL styles,
   * derived strictly from the current job's approved ScriptContent (no static demo strings).
   */
  generateCandidates(input: GenerateHookTitlesInput): HookTitleGenerationResult {
    const script = ScriptContentSchema.parse(input.script);
    const displayDuration = Math.min(1.5, Math.max(0.8, input.displayDurationS ?? 1.2));
    const topicPhrase = extractTopicPhrase(script.topic);
    const cleanTitle = truncateToMaxChars(script.title, 120);
    const shortHook = extractShortHookClause(script);
    const turningClause = extractTurningClause(script);
    const coreClause = truncateToMaxChars(script.coreMessage.split(/[.!?]/)[0] ?? script.coreMessage, 90);

    const rawSpecs: Array<{
      style: HookTitleStyle;
      rawText: string;
      preset: HookTitle['animationPreset'];
      reasoning: string;
    }> = [
      {
        style: 'CURIOSITY',
        rawText: cleanTitle.length >= 3 ? cleanTitle : `Góc nhìn khác về ${topicPhrase}`,
        preset: 'fade_in_subtle',
        reasoning: `Sử dụng Hook Title đã duyệt từ kịch bản "${script.title}" (không cắt cụt chữ).`,
      },
      {
        style: 'SHOCK',
        rawText: `${topicPhrase}: ${coreClause}`,
        preset: 'pop_scale_subtle',
        reasoning: `Nêu thẳng thông điệp cốt lõi từ kịch bản "${script.title}".`,
      },
      {
        style: 'CONTRAST',
        rawText: turningClause.length >= 12 ? turningClause : `Góc nhìn khác về ${topicPhrase}`,
        preset: 'slide_up_subtle',
        reasoning: 'Đặt góc nhìn chuyển đổi trực tiếp từ đoạn TURNING_POINT của kịch bản.',
      },
      {
        style: 'EMOTIONAL',
        rawText: shortHook,
        preset: 'fade_in_subtle',
        reasoning: 'Rút gọn từ câu mở đầu của chính kịch bản để giữ cảm xúc tự nhiên.',
      },
      {
        style: 'CONTROVERSIAL',
        rawText: `${topicPhrase}: nên nhìn theo cách nào?`,
        preset: 'fade_in_subtle',
        reasoning: `Gợi mở thảo luận đa chiều cho chủ đề "${script.topic}".`,
      },
    ];

    const candidates: HookTitle[] = rawSpecs.map((spec) => {
      const clampedText = truncateToMaxChars(spec.rawText, 120);
      const lines = wrapVietnameseLines(clampedText, 22, 3);
      const lineCount: 1 | 2 | 3 = lines.length >= 3 ? 3 : lines.length === 2 ? 2 : 1;
      return {
        text: clampedText,
        style: spec.style,
        displayDuration,
        lineCount,
        position: { x: 540, y: 450 },
        animationPreset: spec.preset,
        reasoning: spec.reasoning,
        sourceScriptVersionId: input.scriptVersionId,
      };
    });

    const preferredIdx = input.preferredStyle
      ? candidates.findIndex((c) => c.style === input.preferredStyle)
      : 0;
    const recommendedIndex = preferredIdx >= 0 ? preferredIdx : 0;

    return HookTitleGenerationResultSchema.parse({
      candidates,
      recommendedIndex,
      recommended: candidates[recommendedIndex]!,
    });
  }

  /**
   * Generates an independent Cover Hook Title (5-8 words target) and an
   * independent In-Video Hook Title (0-1.2s), both grounded in the job's script.
   */
  generateCoverAndVideoHooks(input: GenerateHookTitlesInput): CoverAndVideoHooks {
    const result = this.generateCandidates(input);
    const inVideoHookTitle = result.recommended;

    const script = ScriptContentSchema.parse(input.script);
    const coverRaw = clampToWordRange(
      extractShortHookClause(script),
      5,
      8,
      script.topic,
    );
    const coverText =
      coverRaw !== inVideoHookTitle.text
        ? coverRaw
        : clampToWordRange(`Góc nhìn mới về ${extractTopicPhrase(script.topic)}`, 5, 8, script.topic);

    const coverLines = wrapVietnameseLines(coverText, 22, 2);
    const coverHookTitle = HookTitleSchema.parse({
      text: coverText,
      style: inVideoHookTitle.style === 'CURIOSITY' ? 'EMOTIONAL' : 'CURIOSITY',
      displayDuration: inVideoHookTitle.displayDuration,
      lineCount: coverLines.length >= 2 ? 2 : 1,
      position: { x: 540, y: 420 },
      animationPreset: 'static',
      reasoning: `Tiêu đề Cover ngắn (5-8 từ) độc lập với Hook mở đầu trong video cho "${script.topic}".`,
      sourceScriptVersionId: input.scriptVersionId,
    });

    return {
      coverHookTitle,
      inVideoHookTitle,
      candidates: result.candidates,
    };
  }

  /**
   * Uses an LlmProvider when available to generate topic-specific Cover & In-Video
   * Hook Titles from the approved script, falling back to deterministic script-derived
   * extraction when the LLM response does not include dedicated hook fields.
   */
  async generateCoverAndVideoHooksWithLlm(
    input: GenerateHookTitlesInput,
    llmProvider?: LlmProvider,
  ): Promise<CoverAndVideoHooks> {
    if (!llmProvider) {
      return this.generateCoverAndVideoHooks(input);
    }

    const script = ScriptContentSchema.parse(input.script);
    const displayDuration = Math.min(1.5, Math.max(0.8, input.displayDurationS ?? 1.2));
    const prompt = [
      `Tạo 2 tiêu đề tiếng Việt ĐỘC LẬP cho video ngắn Vạn Góc Nhìn dựa trên kịch bản sau:`,
      `Chủ đề: ${script.topic}`,
      `Thông điệp cốt lõi: ${script.coreMessage}`,
      `Lời thoại: ${script.segments.map((s) => s.text).join(' ')}`,
      `Trả về JSON: { "coverHookText": "5-8 từ ngắn gọn", "inVideoHookText": "5-8 từ ngắn gọn, nổi bật, khác coverHookText", "style": "CURIOSITY|SHOCK|CONTRAST|EMOTIONAL|CONTROVERSIAL", "reasoning": "..." }`,
    ].join('\n');

    try {
      const raw = await llmProvider.generateStructured<{
        coverHookText?: string;
        inVideoHookText?: string;
        style?: HookTitleStyle;
        reasoning?: string;
      }>({
        prompt,
        schemaName: 'CoverAndVideoHooksSchema',
      });

      if (
        typeof raw?.coverHookText === 'string' &&
        raw.coverHookText.trim().length >= 5 &&
        typeof raw?.inVideoHookText === 'string' &&
        raw.inVideoHookText.trim().length >= 5 &&
        raw.coverHookText.trim() !== raw.inVideoHookText.trim()
      ) {
        const style: HookTitleStyle = raw.style ?? input.preferredStyle ?? 'CURIOSITY';
        const coverText = truncateToMaxChars(raw.coverHookText, 120);
        const videoText = truncateToMaxChars(raw.inVideoHookText, 120);
        const coverLines = wrapVietnameseLines(coverText, 22, 3);
        const videoLines = wrapVietnameseLines(videoText, 22, 3);

        const coverHookTitle = HookTitleSchema.parse({
          text: coverText,
          style,
          displayDuration,
          lineCount: coverLines.length >= 3 ? 3 : coverLines.length === 2 ? 2 : 1,
          position: { x: 540, y: 420 },
          animationPreset: 'static',
          reasoning: raw.reasoning ?? `Cover hook động cho chủ đề "${script.topic}".`,
          sourceScriptVersionId: input.scriptVersionId,
        });

        const inVideoHookTitle = HookTitleSchema.parse({
          text: videoText,
          style,
          displayDuration,
          lineCount: videoLines.length >= 3 ? 3 : videoLines.length === 2 ? 2 : 1,
          position: { x: 540, y: 450 },
          animationPreset: 'fade_in_subtle',
          reasoning: raw.reasoning ?? `In-video hook động cho chủ đề "${script.topic}".`,
          sourceScriptVersionId: input.scriptVersionId,
        });

        const base = this.generateCandidates(input);
        return {
          coverHookTitle,
          inVideoHookTitle,
          candidates: [inVideoHookTitle, ...base.candidates.slice(1)],
        };
      }
    } catch {
      // Only fall back to script-derived extraction if the LLM schema doesn't support hook prompts
      // (e.g. a single-purpose test mock that only returns ScriptContent/Storyboard).
    }

    return this.generateCoverAndVideoHooks(input);
  }
}
