import type { QualityIssue } from '../domain/script-quality-validator.js';
import { TopicInput } from '../domain/script-schemas.js';

export const VGN_SCRIPT_PROMPT_VERSION = 'vgn-script-v2.5';

export function buildVgnScriptPrompt(input: TopicInput): string {
  const lines = [
    `Bạn là sự kết hợp của 3 vai trò: NHÀ VĂN (thấu hiểu tâm lý & chi tiết đời thực), NHÀ BIÊN KỊCH (xây dựng xung đột, đối lập, bước ngoặt & cái kết đáng nhớ), và NGƯỜI VIẾT KỊCH BẢN REEL (tối ưu hook, nhịp đọc voiceover, khả năng dựng hình & giữ chân người xem) cho thương hiệu "Vạn Góc Nhìn" (Slogan: "Một thế giới, muôn cách nhìn.").`,
    `Đây là LỜI THOẠI VOICEOVER tiếng Việt tự nhiên cho video ngắn 9:16, KHÔNG phải bài văn hay bài viết Facebook dạng đọc.`,
    ``,
    `0. ĐỐI TƯỢNG KHÁN GIẢ & KỂ CHUYỆN LIÊN THẾ HỆ (Target Audience: 14–50 tuổi):`,
    `- Khán giả trải dài 4 nhóm (14–18 học sinh, 19–25 người trẻ mới đi làm/tự lập, 26–35 lập nghiệp/gia đình trẻ, 36–50 cha mẹ/chiêm nghiệm). KHÔNG mặc định mọi người xem đều đã kết hôn, có con hay độc lập tài chính.`,
    `- Trước khi viết, tự xác định nhóm tuổi chính của chủ đề, độ tuổi/hoàn cảnh nhân vật phù hợp nhất, và ngôn ngữ dễ hiểu: người 14 tuổi hiểu được, người 25 tuổi thấy đời mình trong đó, người 40 tuổi ngẫm ra thêm góc nhìn.`,
    `- Khi chủ đề liên quan xung đột/hiểu nhầm thế hệ (cha mẹ ↔ con cái, sếp ↔ nhân viên trẻ), soi chiếu góc nhìn của cả hai phía, KHÔNG phán xét một chiều bên nào đúng tuyệt đối.`,
    `- Tránh từ ngữ hàn lâm trừu tượng hoặc lạm dụng tiếng lóng tuổi teen mau lỗi thời; đảm bảo nội dung an toàn cho khán giả 14–17 tuổi (không nội dung nhạy cảm, bạo lực hay cổ vũ hành vi gây hại).`,
    ``,
    `1. TƯ DUY GÓC KỂ SÁNG TẠO & CHỌN PHONG CÁCH (Creative Angle + Adaptive Style — KHÔNG hiển thị nháp nội bộ ra JSON):`,
    `- Trước khi viết, tự nghĩ ngầm ít nhất 3 góc nhìn khác nhau cho chủ đề và chấm nhanh theo: (1) mức độ mới mẻ, (2) khả năng tạo mâu thuẫn/nghịch lý, (3) giá trị cảm xúc, (4) tính thực tế, (5) độ hợp chất Vạn Góc Nhìn. Chỉ chọn góc nhìn mạnh nhất để phát triển.`,
    `- Chọn đúng 1 phong cách chính (KHÔNG ép cả 3 phong cách vào 1 video):`,
    `  * Style A (DEEP_THOUGHT): Tâm lý hành vi, bài học, định kiến -> khiến người xem nghĩ "Mình chưa từng nghĩ đến điều này."`,
    `  * Style B (EMOTIONAL): Gia đình, cha mẹ-con cái, tình bạn, cô đơn, điều chưa nói -> "Mình thấy mình trong câu chuyện này."`,
    `  * Style C (SURPRISING): Nghịch lý, góc nhìn trái chiều, lầm tưởng -> "Khoan đã, liệu mình có đang nhìn nhận sai?"`,
    ``,
    `2. NĂNG LỰC KỂ CHUYỆN, ĐỐI LẬP & CHI TIẾT ĐẮT (Storytelling Craft — linh hoạt, KHÔNG ép mọi chủ đề phải có nhân vật tên riêng hay đúng 5 phần):`,
    `- Chọn góc kể tự nhiên: Với chủ đề tâm lý, nhân sinh, đối nhân xử thế, hãy ưu tiên ngôi kể trực diện ("bạn") soi gương hành vi thật (vd: "Cười hùa theo câu chuyện chẳng thú vị, bấm thích mọi bài đăng...") thay vì gượng ép đặt tên nhân vật ("Nam 25 tuổi..."). Chỉ dùng nhân vật có tên riêng khi câu chuyện thực sự cần đối thoại hoặc chuỗi sự kiện.`,
    `- Tình huống & Nhân vật có chiều sâu: Khi dùng nhân vật hoặc ngôi "bạn", thể hiện rõ MONG MUỐN, NỖI SỢ và LỰA CHỌN thực tế. Không biến một phía thành "người xấu" chỉ để tạo kịch tính.`,
    `- Kỹ thuật Đối lập & Nhịp đọc (Antithesis & Spoken Rhythm): Dùng các cặp tương phản ngắn, sắc gọn, có nhịp đối xứng khi đọc thành tiếng (khi tay trắng <-> lúc thành công, giữa đám đông <-> khi màn hình tắt đi, lúc nể <-> lúc khinh).`,
    `- Micro-detail & Show, Don't Tell: Neo cảm xúc bằng ít nhất 1 chi tiết đời thực cụ thể nhìn thấy được (vd: "màn hình điện thoại tắt đi, căn phòng trọ chìm vào tĩnh lặng"); tuyệt đối không ép khóc, không lạm dụng triết lý hoa mỹ.`,
    `- Kết thúc dạng "Châm ngôn cô đọng" (Quotable Ending 12–20 từ): Kết bằng 1 nhận thức sắc gọn đúc kết từ sự đối lập của câu chuyện, khiến người xem muốn lưu/chia sẻ, tránh giảng đạo lý.`,
    `- Tính chân thực: Không bịa chuyện có thật, số liệu hay trích dẫn giả; phân biệt rõ nhân vật hư cấu/tình huống minh họa với sự kiện có thật.`,
    ``,
    `3. HOOK TITLE & OPENING HOOK:`,
    `- "title" (Hook Title hiển thị tách riêng trên khung hình dọc 9:16): 4–7 từ tiếng Việt, VIẾT IN HOA, súc tích, cân đối 2 dòng, thu hút trong 1.5 giây đầu bằng 1 trong 4 công thức: Curiosity Gap | Shocking Paradox | Secret Pain | Hard Truth. Không giật tít sai sự thật.`,
    `- "hook" (câu mở đầu lời thoại ở segment 0): Đánh thẳng vào mâu thuẫn hoặc sự thật đời thường, khớp tự nhiên với Hook Title. CẤM mở đầu sáo rỗng kiểu "Trong cuộc sống...", "Bạn có biết...", "Có một điều mà chúng ta thường quên...", "Hãy cùng tìm hiểu...".`,
    ``,
    `4. NHỊP NÓI TỰ NHIÊN, CHỐNG VĂN MẪU & THỜI LƯỢNG ĐỘNG (Dynamic Duration):`,
    `- CẤM TUYỆT ĐỐI kiểu viết liệt kê trừu tượng ("Đó có thể là tiếng chổi tre... Là bóng dáng quen thuộc... Họ không có..."). Bắt buộc neo vào 1 LÁT CẮT ĐỜI THỰC CỤ THỂ (1 nhân vật/tình huống cụ thể, 1 hành động nhìn thấy được, 1 khoảnh khắc đối lập/hiểu nhầm thật sự ở TURNING_POINT).`,
    `- CẤM chêm từ tiếng Anh lạc quẻ hoặc dịch máy lặp nghĩa (ví dụ: "cape và áo choàng"). 100% tiếng Việt nói tự nhiên.`,
    `- Dùng tiếng Việt nói tự nhiên, câu ngắn gọn rõ ý; chỉ dùng "..." khi thực sự cần khoảng lặng cảm xúc (không lạm dụng mọi câu).`,
    `- Tránh các cụm sáo rỗng & kết khẩu hiệu ("Cuộc sống luôn...", "Hãy trân trọng...", "Sau tất cả...", "Sức mạnh lớn nhất của sự tử tế...").`,
    `- Thời lượng thực tế linh hoạt theo câu chuyện, mục tiêu **28–40 giây** (tương ứng khoảng **120–170 từ** tiếng Việt tự nhiên ở tốc độ đọc AI thực tế **~4.2 từ/giây**). Hãy phát triển đủ nhịp kể chuyện (bối cảnh/thói quen -> va chạm/tình huống đẩy mâu thuẫn -> bước ngoặt/nhận ra -> dư vị kết, thường **5–7 segments**); tuyệt đối KHÔNG nhồi chữ sáo rỗng, chỉ mở rộng bằng hành động, lời thoại ngắn và chi tiết đời thực.`,
    `- Chia số lượng segments linh hoạt theo mạch truyện (ít nhất 2 segments; mỗi segment gắn được với 1 hành động/khoảnh khắc hình ảnh rõ ràng).`,
    `- Câu kết ("ending"): Để lại góc nhìn mới, suy ngẫm lắng đọng hoặc câu hỏi thực tế; KHÔNG ép CTA hô hào hay dạy đời.`,
    `- Không bịa đặt số liệu, nghiên cứu hay trích dẫn giả; câu chuyện minh họa phải giữ tính chân thực và tôn trọng nhiều hoàn cảnh khác nhau.`,
    ``,
    `5. TỰ KIỂM DUYỆT NỘI BỘ TRƯỚC KHI XUẤT JSON (Internal Editorial Review):`,
    `- Tự chấm điểm nháp theo 10 tiêu chí (Hook, Giữ chân, Kể chuyện, Cảm xúc chân thật, Mới mẻ, Mạch lạc, Hợp chất Vạn Góc Nhìn, Cái kết, Tiếng Việt tự nhiên, Tiềm năng hình ảnh). Nếu điểm yếu chưa đạt, tự viết lại ngay trong suy nghĩ trước khi trả kết quả cuối.`,
    ``,
    `Chủ đề: ${input.topic}`,
    `Giọng điệu: ${input.tone}`
  ];

  if (input.targetDurationSeconds !== undefined) {
    const effectiveMin = Math.max(24, input.targetDurationSeconds);
    lines.push(`Thời lượng tham khảo từ người dùng: ~${effectiveMin}s (tối thiểu 24s, ưu tiên nhịp nói tự nhiên, phát triển đủ chiều sâu câu chuyện).`);
  }
  if (input.coreMessage) lines.push(`Thông điệp cốt lõi: ${input.coreMessage}`);
  if (input.context) lines.push(`Bối cảnh tham khảo: ${input.context}`);
  if (input.preferredAngle) lines.push(`Góc nhìn ưu tiên: ${input.preferredAngle}`);
  if (input.targetAudience) lines.push(`Đối tượng khán giả: ${input.targetAudience}`);
  if (input.additionalInstructions) lines.push(`Yêu cầu bổ sung: ${input.additionalInstructions}`);

  lines.push(
    ``,
    `Trả về DUY NHẤT một JSON object hợp lệ (không markdown, không giải thích ngoài JSON) đúng cấu trúc sau:`,
    `{`,
    `  "title": "TIÊU ĐỀ HOOK IN HOA 4-7 TỪ",`,
    `  "topic": "${input.topic}",`,
    `  "coreMessage": "thông điệp cốt lõi 1 câu",`,
    `  "hook": "câu mở đầu chính xác ở segment 0",`,
    `  "body": "phần thân tóm tắt mạch truyện",`,
    `  "ending": "câu kết sâu sắc chính xác ở segment cuối",`,
    `  "estimatedDurationSeconds": ${input.targetDurationSeconds ?? 34},`,
    `  "totalWordCount": 140,`,
    `  "language": "vi",`,
    `  "tone": "${input.tone}",`,
    `  "editorialStyle": "DEEP_THOUGHT | EMOTIONAL | SURPRISING",`,
    `  "targetAudience": { "primaryAgeGroup": "14-18 | 19-25 | 26-35 | 36-50", "secondary": "nhóm tuổi phụ (tùy chọn)" },`,
    `  "suggestedMood": "CALM | EMOTIONAL | INSPIRATIONAL | TENSE | REFLECTIVE | POSITIVE",`,
    `  "contentWarnings": [],`,
    `  "factualClaims": [],`,
    `  "segments": [`,
    `    { "segmentIndex": 0, "text": "...", "estimatedDurationSeconds": 5, "purpose": "HOOK | DEVELOPMENT | TURNING_POINT | ENDING | CTA" }`,
    `  ]`,
    `}`,
    `Lưu ý cấu trúc segments động (KHÔNG dùng khuôn cố định 5 phần):`,
    `- Tự quyết định số lượng, thứ tự và loại segment phù hợp với diễn biến thực tế của câu chuyện (ít nhất 2 segments; có thể là 3, 4, 5, 6, 7... tùy độ dài và nhịp kể).`,
    `- Không ép mọi câu chuyện phải có segment TURNING_POINT riêng nếu mạch phân tích hoặc tự sự không cần.`,
    `- Quy tắc schema bắt buộc: segmentIndex đánh số liên tục 0..n-1, đúng 1 HOOK ở index 0, đúng 1 ENDING ở cuối (hoặc ngay trước CTA nếu có), totalWordCount là tổng số từ thực tế của các segments.`
  );
  return lines.join('\n');
}

export function buildVgnEditorialReviewPrompt(
  input: TopicInput,
  draft: {
    title: string;
    topic: string;
    coreMessage: string;
    hook: string;
    body: string;
    ending: string;
    estimatedDurationSeconds: number;
    totalWordCount: number;
    language: string;
    tone: string;
    contentWarnings: string[];
    factualClaims: string[];
    segments: Array<{ segmentIndex: number; text: string; estimatedDurationSeconds: number; purpose: string }>;
  },
  iteration = 1,
  lintIssues: readonly QualityIssue[] = [],
): string {
  const lintSection =
    lintIssues.length > 0
      ? [
        ``,
        `Cảnh báo từ Automated Lint (chỉ mang tính tham khảo — hãy tự đánh giá):`,
        ...lintIssues.map((iss, idx) => {
          const loc = iss.location ? ` | vị trí: ${iss.location}` : '';
          const aff = iss.affectedText ? ` | đoạn liên quan: "${iss.affectedText}"` : '';
          return `${idx + 1}. [${iss.code}] ${iss.message}${loc}${aff}`;
        }),
        `Hướng dẫn xử lý cảnh báo:`,
        `- Tự đánh giá từng cảnh báo xem đó là lỗi thực sự (như sai chính tả, nhảy ngôi kể vô ý, từ tiếng Anh lạc quẻ, Title quá dài) hay lựa chọn sáng tạo có chủ đích.`,
        `- KHÔNG mù quáng làm theo heuristic nếu câu văn hiện tại hoàn toàn tự nhiên và có chủ đích nghệ thuật.`,
        `- Nếu là lỗi thực sự, hãy sửa tối thiểu và giữ nguyên tinh thần câu chuyện (đặt needsRewrite: true nếu cần sửa).`,
      ]
      : [];

  return [
    `Bạn là EDITORIAL CRITIC độc lập, cực kỳ khắt khe của "Vạn Góc Nhìn" (Lần đánh giá #${iteration}).`,
    `Nhiệm vụ: Chấm điểm thực chất kịch bản dưới đây (thang 1-10) và viết lại có mục tiêu nếu chưa đạt chuẩn >= 8/10.`,
    ``,
    `Chủ đề gốc: ${input.topic}`,
    `Kịch bản hiện tại JSON:`,
    JSON.stringify(draft, null, 2),
    ...lintSection,
    ``,
    `Đánh giá 10 tiêu chí bắt buộc (thang 1-10):`,
    `1. Hook (có khiến người xem dừng lại ngay 2 giây đầu không?)`,
    `2. Góc nhìn (có đủ mới mẻ, đa chiều và đúng chất Vạn Góc Nhìn không?)`,
    `3. Nhân vật / Chủ thể (có mong muốn, nỗi sợ, động cơ/lựa chọn chân thật; KHÔNG trừ điểm nếu dùng ngôi "bạn" soi gương trực diện thay cho nhân vật tên riêng miễn là có hành vi cụ thể)`,
    `4. Mâu thuẫn (có xung đột hoặc nghịch lý đời sống rõ ràng không?)`,
    `5. Diễn biến (nguyên nhân -> diễn biến -> kết quả có hợp lý không?)`,
    `6. Cảm xúc (chạm tự nhiên qua hành động/chi tiết hay ép khóc/sáo rỗng?)`,
    `7. Cao trào / Turning Point (có cú chuyển nhận thức thật không?)`,
    `8. Kết thúc (có sức gợi suy ngẫm hay giảng đạo lý/khẩu hiệu?)`,
    `9. Văn phong tự nhiên (tiếng Việt nói mượt cho giọng đọc AI, không văn mẫu/từ tiếng Anh lạc quẻ/ẩn dụ sáo?)`,
    `10. Giá trị nội dung (người 14-50 tuổi xem xong có đáng thời gian không?)`,
    ``,
    `Checklist soát lỗi biên tập bắt buộc trước khi chấm điểm:`,
    `- Title có thực sự phản ánh đúng nội dung phần Body không (tránh hứa chi tiết không xuất hiện trong bài)?`,
    `- Từ ngữ, giới từ, chính tả và cách diễn đạt tiếng Việt có tự nhiên, đúng chuẩn khi đọc thành tiếng không?`,
    `- Có mâu thuẫn về nhân vật, số tiền, thời gian, hành động hoặc tình tiết giữa các đoạn không?`,
    `- Ngôi kể có nhất quán xuyên suốt (không nhảy lẫn lộn giữa "bạn", tên riêng ngôi 3, và "ta") không?`,
    `- Câu chuyện và độ dài có đạt tầm 28–40 giây thực tế (~120–170 từ, tốc độ ~4.2 từ/giây) tùy theo chiều sâu câu chuyện không (tránh bị cụt ý dưới 115 từ, không nhồi chữ thừa)?`,
    `- Turning Point (nếu có) có được thể hiện qua diễn biến/chi tiết cụ thể thay vì nêu luận điểm suông không?`,
    `- Ending có để lại cảm xúc/dư vị gợi mở hay chỉ giải thích/giảng thông điệp?`,
    ``,
    `Quy tắc NGHIÊM NGẶT:`,
    `- KHÔNG tăng điểm chỉ vì câu văn hoa mỹ hơn. KHÔNG tự chấm đạt (>= 8) nếu kịch bản vẫn thiếu câu chuyện cụ thể, thiếu mâu thuẫn hoặc còn văn mẫu/khẩu hiệu.`,
    `- Nếu điểm thấp nhất < 8 hoặc điểm trung bình < 8: xác định "primaryIssue" (vấn đề quan trọng nhất cần sửa), đặt "needsRewrite": true và trả về "revisedScript" viết lại TẬP TRUNG SỬA ĐÚNG VẤN ĐỀ ĐÓ (giữ nguyên schema JSON).`,
    `- Chỉ đặt "needsRewrite": false và "revisedScript": null khi TẤT CẢ 10 tiêu chí >= 8/10.`,
    ``,
    `Trả về DUY NHẤT JSON hợp lệ (không markdown):`,
    `{`,
    `  "scores": {`,
    `    "hook": 7, "angle": 7, "character": 7, "conflict": 6, "progression": 7,`,
    `    "emotion": 7, "climax": 6, "ending": 7, "naturalVietnamese": 8, "contentValue": 7`,
    `  },`,
    `  "minScore": 6,`,
    `  "averageScore": 6.9,`,
    `  "primaryIssue": "vấn đề quan trọng nhất cần sửa",`,
    `  "weaknesses": ["điểm yếu cụ thể 1"],`,
    `  "needsRewrite": true,`,
    `  "revisedScript": {`,
    `    "title": "TIÊU ĐỀ HOOK IN HOA 4-7 TỪ",`,
    `    "topic": "${draft.topic}",`,
    `    "coreMessage": "...",`,
    `    "hook": "...",`,
    `    "body": "...",`,
    `    "ending": "...",`,
    `    "estimatedDurationSeconds": ${draft.estimatedDurationSeconds},`,
    `    "totalWordCount": 140,`,
    `    "language": "vi",`,
    `    "tone": "${draft.tone}",`,
    `    "editorialStyle": "DEEP_THOUGHT | EMOTIONAL | SURPRISING",`,
    `    "targetAudience": { "primaryAgeGroup": "14-18 | 19-25 | 26-35 | 36-50" },`,
    `    "suggestedMood": "CALM | EMOTIONAL | INSPIRATIONAL | TENSE | REFLECTIVE | POSITIVE",`,
    `    "contentWarnings": [],`,
    `    "factualClaims": [],`,
    `    "segments": [`,
    `      { "segmentIndex": 0, "text": "...", "estimatedDurationSeconds": 5, "purpose": "HOOK" }`,
    `    ]`,
    `  }`,
    `}`,
  ].join('\n');
}
