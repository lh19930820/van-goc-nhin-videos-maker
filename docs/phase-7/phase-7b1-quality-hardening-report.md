# Phase 7B.1 — Script Quality Hardening Report

> **Trạng thái**: **PASS** — Dừng lại chờ người dùng review và phê duyệt trước khi chuyển sang Phase 7B.2.

---

## 1. Các thay đổi đã thực hiện
1. [script-schemas.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/domain/script-schemas.ts):
   * Chặn `NaN` / `Infinity` (`.finite()`), giới hạn `segment.estimatedDurationSeconds` (`1–20s`).
   * Bắt buộc `HOOK` ở vị trí đầu (`index 0`, duy nhất `1` lần), `ENDING` ở cuối (duy nhất `1` lần, hoặc ngay trước `CTA` nếu có `CTA`).
   * Kiểm tra `totalWordCount` nhất quán với số từ thực tế trong segments (sai số cho phép `±30%` hoặc `±10` từ).
2. [script-quality-validator.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/domain/script-quality-validator.ts):
   * Bổ sung kiểm tra `DURATION_TARGET_DEVIATION`, `REPEATED_CONTENT_HEURISTIC`, `CTA_PRESENT_WARNING`, giữ nguyên mọi issue codes ổn định, không tự động sửa nội dung.
3. [vgn-script-prompt.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/prompts/vgn-script-prompt.ts):
   * Nâng version từ `vgn-script-v1.0` lên **`vgn-script-v1.1`**, nhấn mạnh **lời thoại voiceover tiếng Việt tự nhiên**, **đa góc nhìn** (thấu hiểu các bên, không tranh cãi giả tạo), không phán xét, không bịa đặt số liệu/trích dẫn, không ép CTA.
4. [phase7b1-quality-hardening.test.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/tests/phase7b1-quality-hardening.test.ts): Bổ sung test đầy đủ cho schema, validator và prompt v1.1.

---

## 2. Phân loại Trạng thái Kiểm chứng
* **`VERIFIED`**:
  * `npm.cmd run build` (`tsc --noEmit`, `strict: true`): **0 lỗi**.
  * `npm.cmd test` (`vitest run`): **33/33 tests PASS** (`6` test files).
* **`PARTIALLY VERIFIED`**:
  * `REPEATED_CONTENT_HEURISTIC` mới kiểm tra trùng lặp câu ở mức chuỗi; chưa kiểm tra lặp ý ngữ nghĩa.
* **`NOT VERIFIED`**:
  * Chất lượng kịch bản thực tế từ LLM provider thật trên chủ đề đa dạng (chưa có `LLM_API_KEY`).
