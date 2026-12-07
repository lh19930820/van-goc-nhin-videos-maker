import { ScriptContent } from '../domain/script-schemas.js';
import { LlmProvider } from '../ports/providers.js';

export interface GenerateReelCaptionInput {
  script: ScriptContent;
  hookTitleText: string;
}

export interface ReelCaptionResult {
  caption: string;
  hashtags: string[];
}

function buildFallbackSeoCaption(input: GenerateReelCaptionInput): ReelCaptionResult {
  const { script, hookTitleText } = input;
  const topicWords = script.topic
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 3);

  const dynamicTag =
    topicWords.length > 0
      ? `#${topicWords.map((w) => w.toLowerCase()).join('')}`
      : '#gocnhin';

  const hashtags = [
    '#vangocnhin',
    dynamicTag,
    '#truongthanh',
    '#ngam',
    '#tamtrang',
    '#baihoccuocsong',
    '#reels',
    '#xuhuong',
  ];

  const caption = [
    `${hookTitleText} — ${script.hook}`,
    '',
    `${script.coreMessage}`,
    '',
    `Bạn đã từng trải qua cảm giác này chưa? Chia sẻ góc nhìn của bạn dưới bình luận nhé.`,
    `👉 Follow Vạn Góc Nhìn ("Một thế giới, muôn cách nhìn.") để xem thêm nhiều câu chuyện đời thực mỗi ngày.`,
    '',
    hashtags.join(' '),
  ].join('\n');

  return { caption, hashtags };
}

export class CaptionService {
  /**
   * Generates a Facebook Reels SEO-optimized Vietnamese caption with a strong
   * opening line, natural keywords, discussion + follow CTA, and 5-7 relevant hashtags.
   */
  async generateReelCaption(
    input: GenerateReelCaptionInput,
    llmProvider?: LlmProvider,
  ): Promise<ReelCaptionResult> {
    if (!llmProvider) {
      return buildFallbackSeoCaption(input);
    }

    const prompt = [
      `Bạn là chuyên gia Content SEO & Facebook Reels Growth cho fanpage "Vạn Góc Nhìn" (Slogan: "Một thế giới, muôn cách nhìn.").`,
      `Hãy viết 1 CAPTION ĐĂNG FACEBOOK REELS chuẩn SEO để tối ưu thuật toán đề xuất (tăng giữ chân, bình luận và lượt Follow tự nhiên) dựa trên kịch bản sau:`,
      `- Chủ đề: ${input.script.topic}`,
      `- Hook Title trên video: ${input.hookTitleText}`,
      `- Lời mở đầu: ${input.script.hook}`,
      `- Thông điệp cốt lõi: ${input.script.coreMessage}`,
      `- Nội dung: ${input.script.segments.map((s) => s.text).join(' ')}`,
      ``,
      `Yêu cầu bắt buộc cho caption:`,
      `1. Dòng đầu tiên (hiển thị trước nút "Xem thêm"): Ngắn gọn, đánh trúng tâm lý, chứa từ khóa chính tự nhiên để kích thích dừng lướt và xem hết video.`,
      `2. Phần thân (2-3 câu ngắn): Gợi mở đồng cảm, không spoil hết kết thúc.`,
      `3. Lời kêu gọi tương tác & Follow tự nhiên: Đặt 1 câu hỏi mở để người xem bình luận góc nhìn cá nhân + mời Follow kênh "Vạn Góc Nhìn" (không giật tít hay ép buộc thô).`,
      `4. Cuối bài: 7-9 hashtags CHỮ THƯỜNG KHÔNG DẤU tối ưu thuật toán tìm kiếm & đề xuất Facebook Reels Việt Nam:`,
      `   - Nhóm bắt buộc (brand + reach Reels): #vangocnhin #reels #xuhuong`,
      `   - Nhóm tâm lý / chiêm nghiệm (chọn lọc phù hợp): #ngam #tamtrang #truongthanh #baihoccuocsong #gocnhin`,
      `   - 2-4 hashtag ngách sát đúng chủ đề của video (ví dụ: #triky #tinhban, hoặc #giadinh #chame, hoặc #taichinh #tienbac...).`,
      ``,
      `Trả về DUY NHẤT JSON: { "caption": "nội dung caption đầy đủ có xuống dòng \\n (đã bao gồm bộ hashtag ở cuối)", "hashtags": ["#vangocnhin", "..."] }`,
    ].join('\n');

    try {
      const raw = await llmProvider.generateStructured<{
        caption?: string;
        hashtags?: string[];
      }>({
        prompt,
        schemaName: 'ReelCaptionSchema',
      });

      if (typeof raw?.caption === 'string' && raw.caption.trim().length >= 30) {
        let captionText = raw.caption.trim();
        const hashtags = Array.isArray(raw.hashtags)
          ? raw.hashtags.filter((h): h is string => typeof h === 'string' && h.startsWith('#')).slice(0, 10)
          : [];
        const requiredTags = ['#vangocnhin', '#reels', '#xuhuong'];
        const missing = requiredTags.filter((tag) => !captionText.toLowerCase().includes(tag));
        if (missing.length > 0) {
          captionText = `${captionText}\n${missing.join(' ')}`;
        }
        return {
          caption: captionText,
          hashtags: hashtags.length > 0 ? hashtags : requiredTags,
        };
      }
    } catch {
      // Fall back to deterministic SEO caption if LLM fails or returns incomplete schema
    }

    return buildFallbackSeoCaption(input);
  }
}
