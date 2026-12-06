# Phase 7B.1 Report — Script Generation & Versioning

> **Trạng thái**: **PASS** — Dừng lại chờ người dùng review và xác nhận trước khi chuyển sang Phase 7B.2.

---

## 1. Các file đã tạo / cập nhật
1. [0003_script_version_metadata.sql](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/db/migrations/0003_script_version_metadata.sql) & [schema.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/db/schema.ts): Bổ sung `status` (`DRAFT` | `APPROVED` | `REJECTED`), `content_json`, `prompt_version`, `provider_name`, `model_version`, `input_hash` cho `script_versions`.
2. [script-schemas.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/domain/script-schemas.ts): `TopicInputSchema`, `ScriptSegmentSchema`, `ScriptContentSchema`, `countVietnameseWords`.
3. [script-quality-validator.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/domain/script-quality-validator.ts): `ScriptQualityValidator` độc lập (`QUALITY_PASS` | `QUALITY_WARNING` | `VALIDATION_ERROR`), không tự ý sửa nội dung.
4. [vgn-script-prompt.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/prompts/vgn-script-prompt.ts): Prompt template `vgn-script-v1.0` theo bản sắc Vạn Góc Nhìn & công thức 5 nhịp.
5. [llm-provider.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/adapters/llm-provider.ts): `OpenAiCompatibleLlmAdapter` (đọc env vars, timeout, error taxonomy) và `MockTestLlmProvider` (chỉ dùng cho test).
6. [script-service.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/services/script-service.ts): `generateScript`, `getScriptVersions`, `getScriptVersionDetail`, `createRevisedVersion`, `approveScriptVersion`, `rejectScriptVersion`.
7. [phase7b1.test.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/tests/phase7b1.test.ts): Unit & SQLite integration tests.

---

## 2. Phân loại Trạng thái Kiểm chứng
* **`VERIFIED`**:
  * `npm.cmd run build` (`tsc --noEmit`, `strict: true`): **0 lỗi**.
  * `npm.cmd test` (`vitest run`): **25/25 tests PASS** (`phase7a`: 8/8, `phase7a-migration-runner`: 5/5, `phase7a-hardening`: 7/7, `phase7b1`: 5/5).
  * Topic validation, ScriptContentSchema, `ScriptQualityValidator`, bounded retry, rollback khi provider lỗi, versioning không overwrite, và tính bất biến của bản `APPROVED` trên SQLite thật.
* **`PARTIALLY VERIFIED`**:
  * `OpenAiCompatibleLlmAdapter` đã kiểm tra biên dịch & logic phân loại lỗi, nhưng **chưa gọi API LLM thật** do chưa cấu hình `LLM_API_KEY` (không tự ý dùng dịch vụ trả phí).
* **`NOT VERIFIED`**:
  * Chất lượng kịch bản thực tế từ một LLM provider cụ thể trên chủ đề tiếng Việt đa dạng.

---

## 3. Giới hạn Provider & Quyền Thương mại
* `OpenAiCompatibleLlmAdapter` yêu cầu `LLM_API_KEY` từ người dùng; chi phí và quyền sử dụng thương mại phụ thuộc hoàn toàn vào điều khoản của nhà cung cấp LLM được cấu hình.
