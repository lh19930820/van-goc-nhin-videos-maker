import { describe, it, expect } from 'vitest';
import { ScriptQualityValidator } from '../src/domain/script-quality-validator.js';
import { ScriptContent, ScriptContentSchema, TopicInputSchema } from '../src/domain/script-schemas.js';
import {
  buildVgnEditorialReviewPrompt,
  buildVgnScriptPrompt,
  VGN_SCRIPT_PROMPT_VERSION,
} from '../src/prompts/vgn-script-prompt.js';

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

  it('4. VGN prompt v2.4 includes brand principles, target audience 14-50, creative angle, storytelling craft, dynamic segments, and editorial critic 8/10', () => {
    expect(VGN_SCRIPT_PROMPT_VERSION).toBe('vgn-script-v2.4');
    const topicInput = TopicInputSchema.parse({ topic: 'Áp lực đồng trang lứa' });
    const prompt = buildVgnScriptPrompt(topicInput);
    expect(prompt).toContain('LỜI THOẠI VOICEOVER');
    expect(prompt).toContain('14–50');
    expect(prompt).toContain('CẤM TUYỆT ĐỐI');
    expect(prompt).toContain("Show, Don't Tell");
    expect(prompt).toContain('KHÔNG dùng khuôn cố định 5 phần');
    const reviewPrompt = buildVgnEditorialReviewPrompt(topicInput, baseScript());
    expect(reviewPrompt).toContain('EDITORIAL CRITIC');
    expect(reviewPrompt).toContain('>= 8/10');
    expect(reviewPrompt).toContain('Checklist soát lỗi biên tập');
  });

  it('5. Phase E2 lint warns on POV whiplash, typos, >8-word title, unintended loanwords, and "là khi" ending without rejecting', () => {
    const validator = new ScriptQualityValidator();
    const script = baseScript({
      title: 'CÚ CLICK CHUỘT ÂM THẦM KẾT LIỄU ƯỚC MƠ ĐỜI NGƯỜI',
      segments: [
        { segmentIndex: 0, text: 'Ngón tay bạn lướt đến ô gửi CV khi bố mẹ cằn nhè.', estimatedDurationSeconds: 6, purpose: 'HOOK' },
        { segmentIndex: 1, text: 'Góc bàn làm việc của Nam có chồng hồ sơ cũ và ảnh check-in.', estimatedDurationSeconds: 6, purpose: 'DEVELOPMENT' },
        { segmentIndex: 2, text: 'Thấu hiểu là khi ta chọn im lặng bước qua.', estimatedDurationSeconds: 6, purpose: 'ENDING' },
      ],
      totalWordCount: 38,
      estimatedDurationSeconds: 18,
    });

    const report = validator.validate(script);
    expect(report.status).toBe('QUALITY_WARNING');
    const codes = report.issues.map((i) => i.code);
    expect(codes).toContain('POV_WHIPLASH_WARNING');
    expect(codes).toContain('SUSPECT_VIETNAMESE_TYPO_WARNING');
    expect(codes).toContain('HOOK_TITLE_TOO_LONG_WARNING');
    expect(codes).toContain('UNINTENDED_LOANWORD_WARNING');
    expect(codes).toContain('CLICHE_ENDING_WARNING');
    expect(report.issues.every((i) => i.severity === 'QUALITY_WARNING')).toBe(true);
  });

  it('6. Phase E2 lint avoids false positives on dialogue quotes, "tình bạn"/"chúng ta", KPI, and 5-vs-non-5 segments', () => {
    const validator = new ScriptQualityValidator();
    const clean3Seg = baseScript({
      title: 'MẤT BẠN KHÔNG CẦN CÃI VÃ',
      segments: [
        { segmentIndex: 0, text: 'Tình bạn không vỡ vì cãi vã, mà vì một người bận chạy KPI.', estimatedDurationSeconds: 6, purpose: 'HOOK' },
        { segmentIndex: 1, text: 'Cậu nhắn cho người bạn thân: "Bạn ơi cuối tuần rảnh gặp nhé" rồi chờ mãi.', estimatedDurationSeconds: 7, purpose: 'DEVELOPMENT' },
        { segmentIndex: 2, text: 'Không chung nhịp sống, hai người tự khắc bước chậm lại rồi xa dần.', estimatedDurationSeconds: 6, purpose: 'ENDING' },
      ],
      totalWordCount: 41,
      estimatedDurationSeconds: 19,
    });

    const r3 = validator.validate(clean3Seg);
    expect(r3.status).toBe('QUALITY_PASS');
    expect(r3.issues).toHaveLength(0);

    const clean5Seg = baseScript({
      title: 'KHOẢNG LẶNG SAU CUỘC GỌI',
      segments: [
        { segmentIndex: 0, text: 'Chuông reo ba hồi rồi tắt.', estimatedDurationSeconds: 4, purpose: 'HOOK' },
        { segmentIndex: 1, text: 'Chúng ta thường nghĩ ngày mai gọi lại vẫn kịp.', estimatedDurationSeconds: 5, purpose: 'DEVELOPMENT' },
        { segmentIndex: 2, text: 'Nhưng ngoài hiên, mẹ vẫn giữ điện thoại trên tay.', estimatedDurationSeconds: 5, purpose: 'TURNING_POINT' },
        { segmentIndex: 3, text: 'Bữa cơm tối nguội dần trên bàn gỗ.', estimatedDurationSeconds: 5, purpose: 'DEVELOPMENT' },
        { segmentIndex: 4, text: 'Có những cuộc gọi chỉ mất ba phút, nhưng người chờ đã đợi cả ngày.', estimatedDurationSeconds: 5, purpose: 'ENDING' },
      ],
      totalWordCount: 51,
      estimatedDurationSeconds: 24,
    });

    const r5 = validator.validate(clean5Seg);
    expect(r5.status).toBe('QUALITY_PASS');
    expect(r5.issues).toHaveLength(0);
  });
});
