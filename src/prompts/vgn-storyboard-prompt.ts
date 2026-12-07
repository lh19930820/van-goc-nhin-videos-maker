import { ScriptContent } from '../domain/script-schemas.js';
import { CharacterProfile } from '../domain/storyboard-schemas.js';

export const VGN_STORYBOARD_PROMPT_VERSION = 'vgn-storyboard-v1.1';

export function buildVgnStoryboardPrompt(input: {
  script: ScriptContent;
  character: CharacterProfile;
}): string {
  const { script, character } = input;
  const segmentsText = script.segments
    .map((s) => `[${s.segmentIndex}] (${s.purpose}, ${s.estimatedDurationSeconds}s): ${s.text}`)
    .join('\n');

  return [
    `Bạn là Đạo diễn Storyboard cho fanpage "Vạn Góc Nhìn" (Slogan: "Một thế giới, muôn cách nhìn.").`,
    `Nhân vật chính thức: ${character.name} (${character.id}) — ${character.styleSummary}.`,
    `Reference bắt buộc: ${character.referenceImagePath}.`,
    `Yêu cầu nghiêm ngặt:`,
    `- Tự quyết định số lượng cảnh (scenes) và số lượng ảnh minh họa dựa theo mạch kể chuyện, sự thay đổi bối cảnh/tình huống và các segment lời thoại (không ép cứng 5–6 cảnh); giữ nguyên 100% lời thoại và dấu tiếng Việt từ các segment bên dưới, không thêm/bớt/đảo thứ tự.`,
    `- Mặc định animationMode: "2D_RIG".`,
    `- characterAction CHỈ được chọn từ 6 hành động đã có asset được duyệt: idle_breathing, walking, sitting, thinking, disappointed, pointing (tuyệt đối không dùng head_nod, head_turn, running, bowing).`,
    `- Viết các trường visualDescription, backgroundDescription, lightingDescription, characterExpression bằng tiếng Anh ngắn gọn, trong sáng, thân thiện (family-friendly) để model tạo ảnh hiểu chính xác.`,
    `- QUAN TRỌNG VỀ BỐI CẢNH THEO ĐÚNG CHỦ ĐỀ: Mỗi cảnh phải mô tả BỐI CẢNH ĐỜI THỰC & ĐẠO CỤ CỤ THỂ gắn trực tiếp với nội dung lời thoại của cảnh đó (ví dụ: bàn ăn gia đình ấm cúng có bát đũa và đèn vàng, bàn làm việc ban đêm với điện thoại sáng màn hình cuộc gọi nhỡ, phòng khách nhìn ra cửa sổ nắng chiều, hành lang nhà cũ...), TUYỆT ĐỐI KHÔNG mô tả nền xám trống rỗng chung chung.`,
    `- Không chèn chữ/watermark vào mô tả hình ảnh.`,
    ``,
    `Kịch bản nguồn (${script.title}):`,
    segmentsText,
    ``,
    `Trả về DUY NHẤT một JSON object hợp lệ (không markdown) đúng cấu trúc sau:`,
    `{`,
    `  "storyboardVersion": 1,`,
    `  "characterProfileId": "${character.id}",`,
    `  "totalScenes": ${script.segments.length},`,
    `  "estimatedDurationSeconds": ${script.estimatedDurationSeconds},`,
    `  "scenes": [`,
    `    {`,
    `      "sceneIndex": 0,`,
    `      "title": "Tên cảnh ngắn",`,
    `      "purpose": "HOOK | DEVELOPMENT | TURNING_POINT | ENDING | CTA",`,
    `      "dialogueText": "nguyên văn text của segment tương ứng",`,
    `      "sourceSegmentIndexes": [0],`,
    `      "estimatedDurationSeconds": 4,`,
    `      "visualDescription": "Mô tả hình ảnh nhân vật và bối cảnh",`,
    `      "characterAction": "idle_breathing",`,
    `      "characterExpression": "Suy tư",`,
    `      "cameraDirection": "Medium shot",`,
    `      "backgroundDescription": "Nền tối ấm áp",`,
    `      "lightingDescription": "Ánh sáng vàng hổ phách dịu",`,
    `      "animationMode": "2D_RIG",`,
    `      "animationPrompt": "Mô tả chuyển động nhẹ",`,
    `      "transitionToNext": "cut",`,
    `      "continuityNotes": "Giữ nguyên Stickman Concept A"`,
    `    }`,
    `  ]`,
    `}`
  ].join('\n');
}
