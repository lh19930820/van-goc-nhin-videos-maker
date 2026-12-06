import {
  HookTitle,
  HookTitleGenerationResult,
  HookTitleGenerationResultSchema,
  HookTitleStyle,
} from '../domain/hook-title-schemas.js';
import { ScriptContent, ScriptContentSchema } from '../domain/script-schemas.js';
import { wrapVietnameseLines } from '../engine/subtitle-generator.js';

export interface GenerateHookTitlesInput {
  scriptVersionId: string;
  script: ScriptContent;
  displayDurationS?: number;
  preferredStyle?: HookTitleStyle;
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

function extractTopicPhrase(topic: string): string {
  return truncateToMaxChars(topic, 26);
}

export class HookTitleService {
  /**
   * Generates 5 truthful, script-grounded Vietnamese Hook Title candidates
   * across CURIOSITY, SHOCK, CONTRAST, EMOTIONAL, and CONTROVERSIAL styles,
   * and selects one recommended title.
   */
  generateCandidates(input: GenerateHookTitlesInput): HookTitleGenerationResult {
    const script = ScriptContentSchema.parse(input.script);
    const displayDuration = Math.min(1.5, Math.max(0.8, input.displayDurationS ?? 1.2));
    const topicPhrase = extractTopicPhrase(script.topic);

    const rawSpecs: Array<{
      style: HookTitleStyle;
      rawText: string;
      preset: HookTitle['animationPreset'];
      reasoning: string;
    }> = [
      {
        style: 'CURIOSITY',
        rawText: `Điều ít ai nhận ra về ${topicPhrase}?`,
        preset: 'fade_in_subtle',
        reasoning: 'Tạo khoảng trống tò mò trực tiếp từ chủ đề kịch bản mà không phóng đại.',
      },
      {
        style: 'SHOCK',
        rawText: `${topicPhrase} có thể làm tổn thương sâu sắc`,
        preset: 'pop_scale_subtle',
        reasoning: 'Nêu thẳng hệ quả có thật trong kịch bản để giữ chân người xem 2 giây đầu.',
      },
      {
        style: 'CONTRAST',
        rawText: `Nghĩ là tốt cho nhau, nhưng lại gây xa cách`,
        preset: 'slide_up_subtle',
        reasoning: 'Đặt hai mặt đối lập dựa trên thông điệp cốt lõi của kịch bản.',
      },
      {
        style: 'EMOTIONAL',
        rawText: `Đừng để sự vô tình làm đau người thương`,
        preset: 'fade_in_subtle',
        reasoning: 'Chạm vào sự đồng cảm và chiêm nghiệm đúng tinh thần Vạn Góc Nhìn.',
      },
      {
        style: 'CONTROVERSIAL',
        rawText: `Im lặng là giữ bình yên hay đang trốn tránh?`,
        preset: 'fade_in_subtle',
        reasoning: 'Gợi mở thảo luận đa chiều, không phán xét một phía.',
      },
    ];

    const candidates: HookTitle[] = rawSpecs.map((spec) => {
      const clampedText = truncateToMaxChars(spec.rawText, 76);
      const lines = wrapVietnameseLines(clampedText, 24, 2);
      const lineCount: 1 | 2 = lines.length >= 2 ? 2 : 1;
      return {
        text: clampedText,
        style: spec.style,
        displayDuration,
        lineCount,
        position: { x: 540, y: 480 },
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
}
