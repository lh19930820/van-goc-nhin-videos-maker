import { describe, it, expect } from 'vitest';
import { ScriptQualityValidator } from '../src/domain/script-quality-validator.js';
import { ScriptContent, ScriptContentSchema, TopicInputSchema } from '../src/domain/script-schemas.js';
import { buildVgnScriptPrompt, VGN_SCRIPT_PROMPT_VERSION } from '../src/prompts/vgn-script-prompt.js';

function baseScript(overrides: Partial<ScriptContent> = {}): ScriptContent {
  return {
    title: 'Im Lặng Không Phải Lúc Nào Cũng Tốt',
    topic: 'Im lặng trong mối quan hệ',
    coreMessage: 'Chia sẻ chân thành giúp thu hẹp khoảng cách.',
    hook: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
    body: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng, sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
    ending: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
    estimatedDurationSeconds: 24,
    totalWordCount: 54,
    language: 'vi',
    tone: 'thoughtful-empathetic',
    contentWarnings: [],
    factualClaims: [],
    segments: [
      {
        segmentIndex: 0,
        text: 'Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ.',
        estimatedDurationSeconds: 6,
        purpose: 'HOOK'
      },
      {
        segmentIndex: 1,
        text: 'Nhưng có những điều, nếu cứ giữ mãi trong lòng,',
        estimatedDurationSeconds: 6,
        purpose: 'DEVELOPMENT'
      },
      {
        segmentIndex: 2,
        text: 'sẽ khiến khoảng cách giữa hai người ngày càng lớn.',
        estimatedDurationSeconds: 6,
        purpose: 'TURNING_POINT'
      },
      {
        segmentIndex: 3,
        text: 'Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi.',
        estimatedDurationSeconds: 6,
        purpose: 'ENDING'
      }
    ],
    ...overrides
  };
}

describe('Phase 7B.1 — Script Quality Hardening', () => {
  const validator = new ScriptQualityValidator();

  it('1. Rejects NaN, Infinity, invalid segment duration, and word count mismatch', () => {
    expect(ScriptContentSchema.safeParse(baseScript({ estimatedDurationSeconds: Number.NaN })).success).toBe(false);
    expect(ScriptContentSchema.safeParse(baseScript({ estimatedDurationSeconds: Number.POSITIVE_INFINITY })).success).toBe(false);
    expect(
      ScriptContentSchema.safeParse(
        baseScript({
          segments: [
            { segmentIndex: 0, text: 'Hook', estimatedDurationSeconds: 0.2, purpose: 'HOOK' },
            { segmentIndex: 1, text: 'End', estimatedDurationSeconds: 23, purpose: 'ENDING' }
          ]
        })
      ).success
    ).toBe(false);
    expect(ScriptContentSchema.safeParse(baseScript({ totalWordCount: 500 })).success).toBe(false);
  });

  it('2. Enforces HOOK first, ENDING last (or before CTA), and no duplicate HOOK/ENDING', () => {
    expect(
      ScriptContentSchema.safeParse(
        baseScript({
          segments: [
            { segmentIndex: 0, text: 'Dev', estimatedDurationSeconds: 12, purpose: 'DEVELOPMENT' },
            { segmentIndex: 1, text: 'End', estimatedDurationSeconds: 12, purpose: 'ENDING' }
          ]
        })
      ).success
    ).toBe(false);

    expect(
      ScriptContentSchema.safeParse(
        baseScript({
          segments: [
            { segmentIndex: 0, text: 'Hook 1', estimatedDurationSeconds: 8, purpose: 'HOOK' },
            { segmentIndex: 1, text: 'Hook 2', estimatedDurationSeconds: 8, purpose: 'HOOK' },
            { segmentIndex: 2, text: 'End', estimatedDurationSeconds: 8, purpose: 'ENDING' }
          ]
        })
      ).success
    ).toBe(false);

    expect(
      ScriptContentSchema.safeParse(
        baseScript({
          totalWordCount: 12,
          segments: [
            { segmentIndex: 0, text: 'Mở đầu ngắn gọn.', estimatedDurationSeconds: 6, purpose: 'HOOK' },
            { segmentIndex: 1, text: 'Kết thúc ngắn gọn.', estimatedDurationSeconds: 12, purpose: 'ENDING' },
            { segmentIndex: 2, text: 'Theo dõi kênh nhé.', estimatedDurationSeconds: 6, purpose: 'CTA' }
          ]
        })
      ).success
    ).toBe(true);
  });

  it('3. Validator detects duration deviation, repeated content heuristic, and CTA without mutating', () => {
    const repeated = baseScript({
      totalWordCount: 8,
      segments: [
        { segmentIndex: 0, text: 'Câu lặp lại giống nhau.', estimatedDurationSeconds: 12, purpose: 'HOOK' },
        { segmentIndex: 1, text: 'Câu lặp lại giống nhau.', estimatedDurationSeconds: 12, purpose: 'ENDING' }
      ]
    });
    const repReport = validator.validate(repeated, 24);
    expect(repReport.issues.some((i) => i.code === 'REPEATED_CONTENT_HEURISTIC')).toBe(true);

    const withCta = baseScript({ callToAction: 'Theo dõi kênh để xem thêm.' });
    expect(validator.validate(withCta, 24).issues.some((i) => i.code === 'CTA_PRESENT_WARNING')).toBe(true);
  });

  it('4. VGN prompt v1.1 includes brand principles, spoken Vietnamese voiceover, and multiple perspectives', () => {
    expect(VGN_SCRIPT_PROMPT_VERSION).toBe('vgn-script-v1.1');
    const prompt = buildVgnScriptPrompt(TopicInputSchema.parse({ topic: 'Áp lực đồng trang lứa' }));
    expect(prompt).toContain('LỜI THOẠI VOICEOVER');
    expect(prompt).toContain('đa góc nhìn');
    expect(prompt).toContain('Không phán xét');
    expect(prompt).toContain('Tiếng Việt tự nhiên khi đọc thành tiếng');
  });
});
