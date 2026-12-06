# Vạn Góc Nhìn AI Reels Factory — Final Architecture Review Pack

> **Trạng thái**: **`READY_FOR_USER_REVIEW`**
> Tài liệu tổng hợp duy nhất từ phiên bản mới nhất của toàn bộ thiết kế Quality-First 2.0, Phase 6 & Phase 7A–7B.1. Không sửa file nguồn, không viết code, không tạo migration.

---

## 1. Product Overview
* **Sản phẩm**: Hệ thống sản xuất **Facebook Reels tiếng Việt hoàn chỉnh** cho fanpage **Vạn Góc Nhìn** (*"Một thế giới, muôn cách nhìn."*).
* **Định hướng**: `QUALITY FIRST — BALANCED BUDGET`.
* **Đầu vào**: Chủ đề/ý tưởng (+ tài liệu tham khảo tùy chọn).
* **Đầu ra bắt buộc**: MP4 (`9:16`, `1080×1920`, `30 fps`, `H.264`, `AAC`), thời lượng mục tiêu `~24s` (linh hoạt `20–34s`, không cắt lời thoại), nhân vật **Stickman Concept A** (`official-character-reference.jpg`), nền tối + ánh sáng vàng ấm nhẹ, giọng đọc **Edge TTS `vi-VN-NamMinhNeural` (`rate=0%`)**, phụ đề tiếng Việt đồng bộ, nhạc nền có bản quyền thương mại, và quy trình **Human Approval** trước khi phát hành.

---

## 2. Quality Standard (`vgn-quality-standard-v2.md`)
* **Rubric 100 điểm (7 Category)**:
  1. `Script & Emotional Impact` (Weight `25`, Min `21`)
  2. `Voice & Narration` (Weight `15`, Min `12`)
  3. `Visual & Character Consistency` (Weight `15`, Min `12`)
  4. `Animation & Motion` (Weight `15`, Min `11`)
  5. `Editing & Pacing` (Weight `10`, Min `8`)
  6. `Subtitle & Audio Mix` (Weight `10`, Min `8`)
  7. `Brand & Technical Format` (Weight `10`, Min `8`)
* **Ngưỡng**: `95–100` (`EXCELLENT`), `90–94` (`GOOD`), `80–89` (`NEEDS_IMPROVEMENT`), `< 80` hoặc bất kỳ Category `< Minimum` (`NEEDS_IMPROVEMENT` trong vòng lặp, hoặc `HARD_REJECTED` nếu hết vòng).
* **11 Critical Hard-Fail Rules** (`HARD_REJECTED` ngay bất kể tổng điểm): Sai/thiếu lời thoại, mất câu cuối, voiceover bị cắt/mute, subtitle sai nội dung/dấu, video hỏng/sai `1080×1920` `30fps`, watermark ngoài, vi phạm license, biến dạng Concept A nghiêm trọng, bịa đặt thông tin, dùng script chưa duyệt.
* **Evidence**: `VERIFIED` | `FAILED` | `UNVERIFIABLE` (`UNVERIFIABLE` không bao giờ tự động `PASS` -> chuyển `PENDING_HUMAN_REVIEW`).

---

## 3. AI Production Roles (`ai-reviewer-spec.md`)
9 vai trò: `Content Strategist`, `Scriptwriter`, `Script Editor / Critic`, `Storyboard Director`, `Visual Producer`, `Animation Producer`, `Audio Producer`, `Independent Quality Reviewer` (chấm độc lập không nhận điểm Producer, đối chiếu Deterministic QC, fallback `MANUAL_REVIEW` khi thiếu evidence), và `Human Approval` (nhận đủ 9 trường Approval Input Contract).

---

## 4. Production Pipeline (`production-pipeline-architecture.md`)
* **Stack**: Node.js 24 + TypeScript (`strict: true`) + Zod + **Drizzle ORM + `node:sqlite`** + FFmpeg (Monolith + Local Worker).
* **Ports & Adapters**: `LlmProvider`, `ImageGenerationProvider`, `ImageToVideoProvider`, `Rig2DAnimationEngine`, `TtsProvider`, `SpeechAlignmentProvider`, `MusicLibraryProvider`, `VideoComposer`, `StorageProvider`.
* **Worker Fencing (`VERIFIED` Phase 7A)**: `claimNextJob` tăng `lease_generation + 1`; mọi `heartbeatJob`, `updateJobStageWithLease`, commit kết quả kiểm tra `workerId + lease_generation` trong `BEGIN IMMEDIATE`. Stale recovery sau `120s`.

---

## 5. Production Workflow (16 Bước — `production-workflow.md`)
1. `Topic Input` (Auto) -> 2. `Content Research` (Auto) -> 3. `Script Generation` (Auto) -> 4. `Script Validation` (**Gate Bắt buộc**, chặn Storyboard nếu `VALIDATION_ERROR`) -> 5. `Storyboard` (Auto) -> 6. `Character & Asset Gen` (Auto) -> 7. `Animation Gen` (Auto) -> 8. `Voice Generation` (Auto) -> 9. `Subtitle Alignment & Gen` (Tùy chọn) -> 10. `Music Selection` (Auto) -> 11. `Video Composition` (Auto) -> 12. `Automated QC` (Auto) -> 13. `Independent Quality Review` (Auto) -> 14. `Quality Improvement Loop` (Auto) -> 15. `Human Approval` (**Gate Bắt buộc**) -> 16. `Export / Release Gate` (**Gate Bắt buộc**).

---

## 6. State Machine (7 Tầng Độc lập)
* **Job**: `PENDING` | `RUNNING` | `QC_RUNNING` | `REVIEWING` | `NEEDS_IMPROVEMENT` | `PENDING_HUMAN_REVIEW` | `PENDING_HUMAN_APPROVAL` | `APPROVED` | `EXPORTING` | `RELEASED` | `HARD_REJECTED` | `FAILED` | `CANCELLED`.
* **Automated QC**: `AUTOMATED_PASS` | `AUTOMATED_FAIL` | `WARNING` | `MANUAL_REVIEW`.
* **AI Reviewer**: `PASS` | `NEEDS_IMPROVEMENT` | `HARD_REJECTED` | `PENDING_HUMAN_REVIEW`.
* **Human Review**: `PASS` | `NEEDS_IMPROVEMENT` | `HARD_REJECTED`.
* **Human Approval**: `APPROVED` | `REJECTED`.
* **Export Status**: `NOT_EXPORTED` | `EXPORTING` | `EXPORT_FAILED` | `RELEASED`.
* **License Eligibility**: `INTERNAL_TEST` | `PRODUCTION_ELIGIBLE` | `BLOCKED`.

---

## 7. Database Design (15 Bảng — `database-design.md`)
* **9 bảng Phase 7A (`VERIFIED`)**: `fanpage_configs`, `reel_jobs`, `script_versions`, `scene_records`, `scene_attempts`, `audio_assets`, `qc_reports`, `approval_records`, `job_event_logs`.
* **5 bảng Quality-First (`PROPOSED`)**: `video_versions`, `revision_attempts`, `provider_usage_records` (CostLedger), `asset_records` (Global `job_id IS NULL` vs Job Asset), `video_asset_usages` (M:N + snapshot checksum/license).
* **1 bảng Archive (`PROPOSED` ở 0004)**: `legacy_migration_archives` (bảo toàn bản ghi cũ không thể backfill mà không tạo `VideoVersion` giả).
* **Approval & Export Gate**: Kiểm tra trong backend `BEGIN IMMEDIATE` transaction; không ghi đè bản đã `RELEASED`.

---

## 8. Quality Improvement Loop (`quality-improvement-loop.md`)
`Produce -> Validate -> Review -> Score -> Diagnose -> Revise -> Revalidate -> Human Approval`.
* `maxRevisionRounds = 3`; chỉ regenerate thành phần bị ảnh hưởng; vô hiệu hóa `ApprovalRecord` cũ; **Stall Detection** theo `overallScore`, `categoryScores`, `criticalFailures`, `resolvedIssues`, `newIssues`, `repeatedIssues`.

---

## 9. Provider & Technology (`provider-comparison.md`)
* `VERIFIED`: Node 24 + TS strict + Zod, Drizzle + `node:sqlite`, Local Filesystem, `FFmpeg 9.0.2-full_build` (GPL v3).
* `PARTIALLY_VERIFIED`: AI Image Gen (Concept A 5/5 cảnh, gặp `429`), 2D Rig (1 cảnh 4s), Edge TTS `vi-VN-NamMinhNeural` (`rate=0%`, lỗi `1006`, chưa có ToS thương mại), `silencedetect`, `Segoe UI` font.
* `PROPOSED`: Dashboard Next.js/React, Forced Alignment PoC, Font SIL OFL (`Be Vietnam Pro`), Independent Reviewer, Quality Loop.
* `BLOCKED`: AI Image-to-Video (trả phí), Music Library (chưa có kho nhạc bản quyền).

---

## 10. Balanced Budget
Local deterministic QC trước (0đ); cache bằng `inputHash` (Canonical JSON + NFC + SHA-256); model routing theo độ khó; `maxJobBudget` + `retryBudget`; ghi `actualCost` hoặc `UNKNOWN`; dừng chờ `EXPLICIT_USER_APPROVAL` khi vượt budget; không fallback âm thầm sang provider đắt hơn.

---

## 11. Implementation Roadmap (`implementation-roadmap.md`)
* **7A** (Core Foundation — `VERIFIED`), **7B.1** (Script + Validator + Versioning — code `VERIFIED`, real LLM `NOT VERIFIED`), **7B.2** (Storyboard), **7B.3** (TTS + Forced Alignment), **7C.1–7C.7** (SVG Rig, 10 Actions, Image Gen, FFmpeg, Automated QC, Independent Reviewer, Improvement Loop + Budget Gate), **7D** (Dashboard + Release Gate), **7E** (Optional Facebook Publishing).

---

## 12. Verification Matrix
* **`VERIFIED`**: Phase 7A DB (9 bảng, `0000`..`0003`, 20 tests), Phase 7B.1 `ScriptService` & `ScriptQualityValidator` (13 tests), FFmpeg `1080×1920` rendering.
* **`PARTIALLY_VERIFIED`**: Image Gen Concept A, 2D Rig (1 cảnh), Edge TTS `vi-VN-NamMinhNeural`, `silencedetect`.
* **`PROPOSED`**: 5 bảng Quality-First + `legacy_migration_archives` + Migration `0004`, Forced Alignment, 10 hành động 2D Rig, Independent Reviewer, Improvement Loop, Dashboard.
* **`BLOCKED`**: AI I2V (trả phí), Music Library (thiếu license).
* **`NOT VERIFIED`**: Real LLM script quality, multi-process OS-level SQLite contention, end-to-end 16-step pipeline.

---

## 13. Open Issues & Quyết định còn chờ
1. Quyền thương mại chính thức của TTS (Edge TTS chỉ dùng `INTERNAL_TEST`; cần Cloud TTS có license cho `PRODUCTION_ELIGIBLE`).
2. Nguồn nhạc nền có giấy phép thương mại rõ ràng.
3. Kết quả PoC Forced Alignment tiếng Việt và 10 hành động 2D Rig.
4. Phê duyệt bộ tài liệu kiến trúc tổng thể trước khi triển khai Phase 7B.2+.

---

## 14. Final Cross-Document Consistency & Báo cáo Nguồn

| File nguồn | Trạng thái đọc | Nội dung sử dụng | Thiếu / Chưa xác minh |
|---|---|---|---|
| `docs/quality/vgn-quality-standard-v2.md` | Đã đọc | Rubric 100đ, 5 states, 11 Hard-Fails | Chưa PoC chấm điểm thật |
| `docs/quality/ai-reviewer-spec.md` | Đã đọc | 9 roles, 6 bước Reviewer, Approval Contract | Chưa triển khai code |
| `docs/quality/quality-improvement-loop.md` | Đã đọc | Loop, Stall Detection, Budget Gate, `inputHash` | Chưa triển khai code |
| `docs/phase-6/production-pipeline-architecture.md` | Đã đọc | Ports/Adapters, Dependency Graph, Fencing | Budget Gate chưa code |
| `docs/phase-6/production-workflow.md` | Đã đọc | 7 tầng enum, 16 bước, Release Gate | End-to-end chưa chạy |
| `docs/phase-6/provider-comparison.md` | Đã đọc | Ma trận công nghệ, FFmpeg GPL v3, 10 actions | I2V & Music đang `BLOCKED` |
| `docs/phase-6/database-design.md` | Đã đọc | 15 bảng (`14+1`), Composite FKs, 0004 | Migration `0004` chưa tạo |
| `docs/phase-6/quality-control-spec.md` | Đã đọc | 10 nhóm QC, 4 trạng thái, `QcReport` | Tách motion nhân vật chưa PoC |
| `docs/phase-6/implementation-roadmap.md` | Đã đọc | Phase 7A–7E, Review Gates | 7B.2–7E chưa triển khai |
| `docs/phase-7/phase-7a-*.md`, `phase-7b1-*.md` | Đã đọc | Bằng chứng 33/33 tests PASS, `tsc` 0 lỗi | Real LLM chưa có `LLM_API_KEY` |
