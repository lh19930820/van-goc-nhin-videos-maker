# Phase 7B.2 — Final Implementation Audit

> **Phạm vi**: Chỉ đọc và kiểm tra code (`storyboard-schemas.ts`, `storyboard-quality-validator.ts`, `storyboard-service.ts`, `tests/phase7b2.test.ts`). Không sửa code, không tạo test mới.

---

## 1. Versioning & Provenance Audit

| Trường | Trạng thái | Vị trí code | Test xác nhận? |
|---|---|---|---|
| `promptVersion` | `PARTIALLY_VERIFIED` | `storyboard-service.ts` L49, L152 (lưu trong `job_event_logs`, chưa có cột riêng trên `scene_records`) | Chưa assert riêng |
| `providerName` | `VERIFIED` | `scene_records.providerUsed` (`storyboard-service.ts` L138) | Có (qua `MockTestLlmProvider`) |
| `modelVersion` | `PARTIALLY_VERIFIED` | `storyboard-service.ts` L51 (nằm trong `inputHash`, chưa lưu cột riêng) | Chưa |
| `inputHash` | `PARTIALLY_VERIFIED` | `storyboard-service.ts` L44–56, L152 (trả về & log, chưa lưu cột riêng) | Chưa assert riêng |
| `scriptVersionId` | `VERIFIED` | `scene_records.scriptVersionId` (`storyboard-service.ts` L131) | Có (`tests/phase7b2.test.ts` #4) |
| `characterReferenceChecksum` | `PARTIALLY_VERIFIED` | `storyboard-service.ts` L48 (mặc định `'unhashed-ref'` nếu caller không truyền) | Chưa |
| `createdAt` | `VERIFIED` | `scene_records.createdAt` (`storyboard-service.ts` L140) | Có |

* **Retry**: `tests/phase7b2.test.ts` #4 xác nhận retry không tạo `scene_records` trùng (`deduplicated: true`, `sbMock.calls === 1`).

---

## 2. Storyboard Quality Validator Audit
* **Validation thực sự**: `5–6` scenes, `sceneIndex` liên tục `0..N-1`, Dialogue Mapping đầy đủ & đúng thứ tự (`SEGMENT_MAPPING_COUNT_MISMATCH`, `SEGMENT_ORDER_OR_DUPLICATE_ERROR`), giữ nguyên lời thoại & dấu tiếng Việt NFC (`DIALOGUE_MISMATCH`).
* **Chỉ có Zod schema**: `visualDescription` (`min(5)`), `characterAction` (`AnimationActionIdSchema`), `characterExpression` (`min(1)`), `animationMode` (`2D_RIG|AI_I2V`).
* **Chỉ có Warning**: `AI_I2V_BLOCKED_WARNING`, `DURATION_MISMATCH` (`> 5s`).
* **Chưa triển khai**: Kiểm tra ngữ nghĩa nội dung hình ảnh có khớp lời thoại hay không, và kiểm tra tính liên tục (`continuity`) giữa các cảnh.

---

## 3. Test Coverage (`tests/phase7b2.test.ts` — 4/4 PASS)
1. `StoryboardSchema` (5–6 scenes) — **PASS** (Unit).
2. `Dialogue Mapping` (sai dấu tiếng Việt, đảo segment) — **PASS** (Unit).
3. `Service` (chặn `DRAFT`, sai `jobId`, JSON lỗi, `429`) — **PASS** (In-memory SQLite + Mock LLM).
4. `Persistence & Deduplication` (5 `scene_records`, `2D_RIG`, Concept A) — **PASS** (Real file SQLite + Mock LLM).

---

## 4. Kết luận & Đề xuất
* **Đánh giá chung**: **`PARTIALLY_VERIFIED`** (đủ điều kiện dùng cho MVP nội bộ với `MockTestLlmProvider`, nhưng cần hoàn thiện nếu muốn provenance chặt hơn).
* **Danh sách sửa tối thiểu đề xuất (nếu muốn hoàn thiện trước 7B.3)**:
  1. Tự động tính SHA-256 của `official-character-reference.jpg` trong `StoryboardService` thay vì `'unhashed-ref'`.
  2. Lưu `inputHash` vào `scene_records` hoặc `job_event_logs` và viết test assert `inputHash` thay đổi khi `CharacterProfile` đổi.
