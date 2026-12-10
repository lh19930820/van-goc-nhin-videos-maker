import { ScriptContent } from '../domain/script-schemas.js';
import { CharacterProfile, SemanticVisualPlan } from '../domain/storyboard-schemas.js';

export const VGN_STORYBOARD_PROMPT_VERSION = 'vgn-storyboard-v2.3';

export function buildVgnStoryboardPrompt(input: {
  script: ScriptContent;
  character?: CharacterProfile;
  semanticPlan?: SemanticVisualPlan;
}): string {
  const { script, semanticPlan } = input;
  const semanticByIndex = new Map(
    (semanticPlan?.segments ?? []).map((seg) => [seg.segmentIndex, seg]),
  );
  const segmentsText = script.segments
    .map((s) => {
      const sem = semanticByIndex.get(s.segmentIndex);
      const base = `[${s.segmentIndex}] (${s.purpose}, ${s.estimatedDurationSeconds}s): ${s.text}`;
      if (!sem) return base;
      return `${base}\n   -> Semantic Analysis: coreMeaning="${sem.coreMeaning}" | emotionalTone="${sem.emotionalTone}" | visualMetaphor="${sem.visualMetaphor}" | shotFocus="${sem.suggestedShotFocus}"`;
    })
    .join('\n');

  return [
    `Bạn là Đạo diễn Storyboard & Thiết kế Nhân vật cho video ngắn "Vạn Góc Nhìn" (Slogan: "Một thế giới, muôn cách nhìn.").`,
    `Mỗi video là một câu chuyện ĐỘC LẬP. KHÔNG ép dùng nhân vật Stickman hay bất kỳ linh vật cố định nào.`,
    ``,
    `NHIỆM VỤ BẮT BUỘC:`,
    `1. Chọn 1 phong cách hình ảnh (visualStyle) bằng tiếng Anh phù hợp nhất với chủ đề & cảm xúc kịch bản (ví dụ: warm 2D editorial storybook illustration, soft cinematic anime-style illustration, expressive gouache illustration, v.v.).`,
    `2. Phân tích kịch bản và định nghĩa đầy đủ Character Reference Profiles (characterProfiles) cho MỌI nhân vật chính và phụ xuất hiện trong câu chuyện:`,
    `   - Ghi rõ chi tiết bất biến xuyên suốt video: ageGender, facialFeatures, hairstyle (kiểu tóc + màu tóc), clothing (trang phục + màu sắc + phụ kiện cụ thể), bodyProportions, distinctiveFeatures, renderingStyle.`,
    `   - Mọi cảnh có nhân vật đó xuất hiện lại phải giữ NGUYÊN khuôn mặt, kiểu tóc, trang phục và tỷ lệ cơ thể; chỉ thay đổi biểu cảm, tư thế, hành động và góc máy.`,
    `3. Lập kế hoạch phân cảnh ĐỘNG theo diễn biến hình ảnh (KHÔNG ép 1 segment thoại = 1 cảnh):`,
    `   - Nếu 1 đoạn thoại dài (> 6 giây) hoặc chứa 2–3 hành động/chuyển biến cảm xúc/chi tiết đắt giá, HÃY TÁCH THÀNH 2–3 CẢNH (visual beats) liên tiếp cùng trỏ về "sourceSegmentIndexes": [i] (chia nhỏ estimatedDurationSeconds hợp lý) và đổi góc máy để tạo NHIỀU ẢNH minh họa sống động hơn (thường 6–12 cảnh cho video 25–40s).`,
    `   - Ngược lại, nếu 2 câu rất ngắn cùng 1 hành động/bối cảnh liên tục, có thể gộp "sourceSegmentIndexes": [i, i+1].`,
    `   - KHÔNG minh họa lời thoại máy móc hoặc chung chung theo từ khóa (như "buồn", "đứng giữa đám đông"). Hãy phân tích Core Meaning + Emotional State của cảnh để chọn hành động cụ thể, đạo cụ đắt giá, hoặc Visual Metaphor giàu sức gợi (ví dụ: hình phản chiếu mờ nhòe trong gương, chiếc ghế trống, mâm cơm nguội) khi ẩn dụ giúp kể chuyện sâu hơn.`,
    `   - Chủ động chọn góc máy & bố cục theo ý nghĩa cảnh: wide shot (cô độc/không gian), medium shot (hành động), close-up (cảm xúc/chi tiết bàn tay/đồ vật), symbolic composition (ẩn dụ); tránh lặp lại 2 cảnh gần giống nhau.`,
    `   - Duy trì tính liên tục (Continuity): giữ nguyên nhân vật, trang phục, ánh sáng và các vật thể quan trọng xuyên suốt các cảnh liên quan.`,
    `   - Giữ chủ thể quan trọng ở vùng giữa khung hình với khoảng trống an toàn trên đỉnh đầu (generous headroom, không cắt đầu nhân vật).`,
    `   - Nếu một đoạn thoại được truyền tải tốt hơn bằng bối cảnh, đồ vật hoặc hình ảnh ẩn dụ (không cần nhân vật), đặt "characterIds": [] và "requiresCharacter": false.`,
    `   - Viết visualDescription, backgroundDescription, lightingDescription, cameraDirection, characterExpression bằng tiếng Anh cụ thể, rõ ràng, trong sáng (family-friendly), tránh các từ dễ gây hiểu nhầm bộ lọc ảnh (tránh dùng "bedroom", "bed", "bathroom", "chains", "ropes", "wine", "skin", "bare", "intimate"; hãy thay bằng "study room", "living room", "couch", "heavy books", "tea", "complexion", v.v.), tuyệt đối không có chữ/watermark trong ảnh.`,
    `   - characterAction chọn từ: idle_breathing, walking, sitting, thinking, disappointed, pointing (chỉ dùng làm metadata chuyển động nhẹ).`,
    `   - animationMode: "2D_RIG".`,
    ``,
    `Kịch bản nguồn (${script.title} — Chủ đề: ${script.topic}):`,
    segmentsText,
    ``,
    `Trả về DUY NHẤT một JSON object hợp lệ (không markdown) đúng cấu trúc sau:`,
    `{`,
    `  "storyboardVersion": 1,`,
    `  "characterProfileId": "story-cast-v1",`,
    `  "visualStyle": "Mô tả phong cách mỹ thuật thống nhất cho cả video bằng tiếng Anh",`,
    `  "characterProfiles": [`,
    `    {`,
    `      "characterId": "char_main",`,
    `      "name": "Tên hoặc vai trò nhân vật",`,
    `      "role": "main",`,
    `      "ageGender": "e.g. 28-year-old Vietnamese man",`,
    `      "facialFeatures": "warm oval face, expressive dark brown eyes, thin eyebrows, light-tan skin",`,
    `      "hairstyle": "short slightly messy black hair with side part",`,
    `      "clothing": "faded olive-green casual overshirt over a plain cream t-shirt, dark navy trousers",`,
    `      "bodyProportions": "medium slim build, natural human proportions",`,
    `      "distinctiveFeatures": "thin round silver eyeglasses",`,
    `      "renderingStyle": "same as video visualStyle"`,
    `    }`,
    `  ],`,
    `  "totalScenes": ${Math.max(script.segments.length, 6)},`,
    `  "estimatedDurationSeconds": ${script.estimatedDurationSeconds},`,
    `  "scenes": [`,
    `    {`,
    `      "sceneIndex": 0,`,
    `      "title": "Tên cảnh ngắn",`,
    `      "purpose": "HOOK | DEVELOPMENT | TURNING_POINT | ENDING | CTA",`,
    `      "dialogueText": "nguyên văn text của segment tương ứng",`,
    `      "sourceSegmentIndexes": [0],`,
    `      "estimatedDurationSeconds": 5,`,
    `      "semanticAnalysis": {`,
    `        "coreMeaning": "core meaning/subtext of this scene in English",`,
    `        "emotionalTone": "emotional atmosphere in English",`,
    `        "visualMetaphor": "concrete visual metaphor or symbolic action in English"`,
    `      },`,
    `      "characterIds": ["char_main"],`,
    `      "requiresCharacter": true,`,
    `      "visualDescription": "Concrete English description of exact subject, action, props, body language, and composition matching the narration",`,
    `      "characterAction": "thinking",`,
    `      "characterExpression": "hesitant and thoughtful",`,
    `      "cameraDirection": "Medium close-up from slight side angle",`,
    `      "backgroundDescription": "Concrete English description of environment, furniture, objects, and atmosphere",`,
    `      "lightingDescription": "Specific lighting mood and color temperature in English",`,
    `      "animationMode": "2D_RIG",`,
    `      "animationPrompt": "Subtle camera zoom-in",`,
    `      "transitionToNext": "cut",`,
    `      "continuityNotes": "Keep char_main exact face, glasses, hairstyle, and olive-green overshirt"`,
    `    }`,
    `  ]`,
    `}`
  ].join('\n');
}
