import { ScriptContent } from '../domain/script-schemas.js';
import { CharacterProfile } from '../domain/storyboard-schemas.js';

export const VGN_STORYBOARD_PROMPT_VERSION = 'vgn-storyboard-v1.0';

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
    `- Chia thành 5–6 cảnh (scenes), giữ nguyên 100% lời thoại và dấu tiếng Việt từ các segment bên dưới, không thêm/bớt/đảo thứ tự.`,
    `- Mặc định animationMode: "2D_RIG".`,
    `- characterAction chỉ chọn từ: idle_breathing, walking, running, sitting, pointing, head_nod, head_turn, bowing, thinking, disappointed.`,
    `- Không chèn chữ/watermark vào mô tả hình ảnh.`,
    ``,
    `Kịch bản nguồn (${script.title}):`,
    segmentsText,
    ``,
    `Trả về JSON hợp lệ theo StoryboardSchema.`
  ].join('\n');
}
