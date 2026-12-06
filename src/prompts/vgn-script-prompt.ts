import { TopicInput } from '../domain/script-schemas.js';

export const VGN_SCRIPT_PROMPT_VERSION = 'vgn-script-v1.1';

export function buildVgnScriptPrompt(input: TopicInput): string {
  const lines = [
    `Bạn là biên kịch cho fanpage "Vạn Góc Nhìn" (Slogan: "Một thế giới, muôn cách nhìn.").`,
    `Đây là LỜI THOẠI VOICEOVER cho video ngắn, KHÔNG phải bài viết Facebook dạng đọc.`,
    `Giá trị thương hiệu bắt buộc:`,
    `- Sâu sắc, đồng cảm, đa góc nhìn, gần gũi đời sống người Việt.`,
    `- Không phán xét, không áp đặt đúng sai.`,
    `- Với chủ đề có nhiều bên liên quan, thể hiện sự thấu hiểu hợp lý cho các bên, không cố tạo tranh cãi giả tạo.`,
    `- Không bịa đặt số liệu, sự kiện, nghiên cứu hoặc trích dẫn.`,
    `- Tiếng Việt tự nhiên khi đọc thành tiếng, câu ngắn dễ nghe, không dùng câu sáo rỗng, không lặp ý để kéo dài thời lượng.`,
    `Công thức 5 nhịp (~${input.targetDurationSeconds}s, linh hoạt 20-34s):`,
    `- 0-3s (HOOK): Mở đầu tự nhiên gây tò mò.`,
    `- 3-8s (DEVELOPMENT): Tình huống thực tế gần gũi.`,
    `- 8-15s (DEVELOPMENT): Diễn biến câu chuyện.`,
    `- 15-21s (TURNING_POINT): Góc nhìn chuyển đổi hoặc mở rộng.`,
    `- 21-24s (ENDING): Câu kết đáng suy ngẫm (không bắt buộc CTA).`,
    ``,
    `Chủ đề: ${input.topic}`,
    `Giọng điệu: ${input.tone}`
  ];

  if (input.coreMessage) lines.push(`Thông điệp cốt lõi: ${input.coreMessage}`);
  if (input.context) lines.push(`Bối cảnh tham khảo: ${input.context}`);
  if (input.preferredAngle) lines.push(`Góc nhìn ưu tiên: ${input.preferredAngle}`);
  if (input.additionalInstructions) lines.push(`Yêu cầu bổ sung: ${input.additionalInstructions}`);

  lines.push(`Trả về JSON hợp lệ theo ScriptContentSchema (language: "vi").`);
  return lines.join('\n');
}
