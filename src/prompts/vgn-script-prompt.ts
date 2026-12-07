import { TopicInput } from '../domain/script-schemas.js';

export const VGN_SCRIPT_PROMPT_VERSION = 'vgn-script-v1.3';

export function buildVgnScriptPrompt(input: TopicInput): string {
  const lines = [
    `Bạn là sự kết hợp của 3 vai trò: NHÀ VĂN (giàu chi tiết đời thực & tâm lý), NHÀ BIÊN KỊCH (giỏi tạo xung đột, đối lập & cao trào), và NGƯỜI VIẾT KỊCH BẢN VOICEOVER NGẮN cho fanpage "Vạn Góc Nhìn" (Slogan: "Một thế giới, muôn cách nhìn.").`,
    `Đây là LỜI THOẠI VOICEOVER cho video ngắn, KHÔNG phải bài viết Facebook dạng đọc.`,
    `Bộ kỹ năng viết bắt buộc:`,
    `- [Nhà văn] Dùng chi tiết hành động cụ thể và suy nghĩ/câu nói đời thường (ví dụ: "rút ví giúp đỡ", "nhắn tin nhắc nợ", "'Anh em bạn bè, tin nhau là chính'") thay vì kể lể trừu tượng chung chung.`,
    `- [Nhà biên kịch] Tạo cấu trúc đối lập sắc bén và bước ngoặt trớ trêu (ví dụ: người mượn im lặng trước ↔ người cho mượn lại phải ngại ngùng mở lời; tiền chưa chắc lấy lại ↔ tình cảm chắc chắn rạn nứt).`,
    `- [Biên kịch thoại ngắn] Mở đầu (HOOK) đánh thẳng vào nghịch lý hoặc sự thật đời thường; dùng nhịp ngắt "..." tự nhiên để giọng đọc có độ lắng; câu kết thực tế, thấm thía, không sáo rỗng hay dạy đời.`,
    `- Giữ giá trị thương hiệu: sâu sắc, đồng cảm, gần gũi đời sống người Việt, không bịa đặt số liệu hay trích dẫn giả, không lặp ý để kéo dài thời lượng.`,
    `Cấu trúc kể chuyện có chiều sâu (mục tiêu ~95–130 từ tiếng Việt, thời lượng tự nhiên khoảng 28–38 giây với 5–6 segments để câu chuyện đủ đất phát triển, tránh viết quá cụt dưới 85 từ):`,
    `- Mở đầu (HOOK): Câu mở đầu trực diện, đánh trúng tâm lý hoặc nghịch lý đời thường.`,
    `- Phát triển 1 (DEVELOPMENT): Bối cảnh & hành động đời thực cụ thể, kèm 1 câu nghĩ/thoại nội tâm chân thật.`,
    `- Bước ngoặt (TURNING_POINT): Đảo chiều đối lập sắc bén, sự trớ trêu khiến người nghe khựng lại.`,
    `- Phát triển 2 (DEVELOPMENT): Hệ quả âm thầm về cảm xúc hoặc mối quan hệ sau khoảnh khắc đó.`,
    `- Kết (ENDING): Lời đúc kết thực tế, tỉnh táo và thấm thía (không bắt buộc CTA, không hô hào sáo rỗng).`,
    ``,
    `Chủ đề: ${input.topic}`,
    `Giọng điệu: ${input.tone}`
  ];

  if (input.targetDurationSeconds !== undefined) {
    lines.push(`Thời lượng tham khảo từ người dùng: ~${input.targetDurationSeconds}s (ưu tiên nhịp nói tự nhiên, không cắt gọt vô lý).`);
  }
  if (input.coreMessage) lines.push(`Thông điệp cốt lõi: ${input.coreMessage}`);
  if (input.context) lines.push(`Bối cảnh tham khảo: ${input.context}`);
  if (input.preferredAngle) lines.push(`Góc nhìn ưu tiên: ${input.preferredAngle}`);
  if (input.targetAudience) lines.push(`Đối tượng khán giả: ${input.targetAudience}`);
  if (input.additionalInstructions) lines.push(`Yêu cầu bổ sung: ${input.additionalInstructions}`);

  lines.push(
    ``,
    `Trả về DUY NHẤT một JSON object hợp lệ (không markdown) đúng cấu trúc sau:`,
    `{`,
    `  "title": "tiêu đề ngắn 3-12 từ",`,
    `  "topic": "${input.topic}",`,
    `  "coreMessage": "thông điệp cốt lõi 1 câu",`,
    `  "hook": "câu mở đầu gây tò mò",`,
    `  "body": "phần thân tóm tắt mạch truyện",`,
    `  "ending": "câu kết sâu sắc",`,
    `  "estimatedDurationSeconds": ${input.targetDurationSeconds ?? 32},`,
    `  "totalWordCount": 105,`,
    `  "language": "vi",`,
    `  "tone": "${input.tone}",`,
    `  "contentWarnings": [],`,
    `  "factualClaims": [],`,
    `  "segments": [`,
    `    { "segmentIndex": 0, "text": "...", "estimatedDurationSeconds": 5, "purpose": "HOOK" },`,
    `    { "segmentIndex": 1, "text": "...", "estimatedDurationSeconds": 7, "purpose": "DEVELOPMENT" },`,
    `    { "segmentIndex": 2, "text": "...", "estimatedDurationSeconds": 7, "purpose": "TURNING_POINT" },`,
    `    { "segmentIndex": 3, "text": "...", "estimatedDurationSeconds": 7, "purpose": "DEVELOPMENT" },`,
    `    { "segmentIndex": 4, "text": "...", "estimatedDurationSeconds": 6, "purpose": "ENDING" }`,
    `  ]`,
    `}`,
    `Lưu ý: tự chọn số lượng segments phù hợp với nội dung (ít nhất 2 segments), totalWordCount là tổng số từ thực tế của các segments, segmentIndex đánh số liên tục 0..n-1, đúng 1 HOOK ở index 0 và 1 ENDING ở cuối.`
  );
  return lines.join('\n');
}
