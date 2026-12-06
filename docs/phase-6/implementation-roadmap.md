# Implementation Roadmap (Phase 7+ — Quality-First Hardened)

> **Trạng thái**: **`READY_FOR_USER_REVIEW`**
> **Stack đã chốt**: Node.js 24 + TypeScript (`strict: true`) + Zod + **Drizzle ORM + `node:sqlite`** + FFmpeg (không microservices, không viết code ở bước cập nhật tài liệu này).

---

## Release & License Gate (Áp dụng xuyên suốt)
* **`INTERNAL_TEST`**: Chạy thử nội bộ (Edge TTS / PoC).
* **`PRODUCTION_ELIGIBLE`**: Toàn bộ tài sản (Font OFL, Music license, TTS/Image ToS) đã xác minh quyền thương mại.
* **`BLOCKED`**: Thiếu quyền sử dụng tài sản bắt buộc -> **cấm** phát hành video.

---

## Phase 7A — Core Foundation *(Đã triển khai & Hardening)*
* **Deliverables**: 9 tables + `0002_fencing.sql` (`lease_generation`) + `0003_script_version_metadata.sql`, `JobService` atomic claiming/heartbeat/fencing, `inputHash`.
* **Evidence**: `tsc --noEmit` (0 lỗi), 20/20 DB/migration tests PASS trên SQLite thật.

---

## Phase 7B — Content, Storyboard & Audio
* **7B.1 — Script Generation, Quality Validator & Versioning** *(Code + Unit/Integration tests đã chạy; Real LLM content quality: `NOT VERIFIED`)*:
  * **Deliverables**: `ScriptService`, `ScriptQualityValidator`, `vgn-script-v1.1`, `OpenAiCompatibleLlmAdapter`.
  * **Acceptance**: Schema + validator + versioning tests PASS; **chưa** đánh dấu hoàn tất chất lượng nội dung thực tế cho đến khi test với LLM thật.
* **7B.2 — Storyboard Generation, Scene Records & Character Profile**:
  * **Deliverables**: `StoryboardEngine` gắn `scene_records` với `script_version_id`, khóa `official-character-reference.jpg` (Concept A).
  * **Acceptance**: 5–6 cảnh map 1-1 với script, 0% sai `script_version_id`.
* **7B.3 — TTS, Audio Validation & Subtitle Alignment**:
  * **Deliverables**: `EdgeTtsAdapter` (`vi-VN-NamMinhNeural`, `rate=0%`, bounded retry `1006`), `AudioValidator`, Forced Alignment PoC + `Manual Subtitle Adjustment`.
  * **Acceptance**: Audio decode 100%, không cắt câu cuối, timestamp SRT khớp audio thực tế + giữ nguyên dấu tiếng Việt.

---

## Phase 7C — Hybrid Animation, Composition, QC, Reviewer & Loop
* **7C.1 — SVG Rig Concept A**: Geometry unit tests (đầu tròn `1:2.5`, xương bất biến) + render pose `1080×608`.
* **7C.2 — Animation Engine (10 hành động MVP)**: Clip `30fps` cho 10 hành động, không NaN/đứt khớp, có frame evidence.
* **7C.3 — AI Image Generation Adapter**: Lưu `scene_attempts`, xử lý `429`, kiểm tra `16:9`.
* **7C.4 — FFmpeg Composer**: Xuất `temp-reel.mp4` (`1080×1920`, `30fps`, H.264/AAC, `-14 LUFS`).
* **7C.5 — Deterministic Automated QC (10 nhóm)**: Chỉ chạy đo lường kỹ thuật (`ffprobe`, `volumedetect`, `blackdetect`, SRT, Safe Area). **Không** tự tạo trạng thái `APPROVED`.
* **7C.6 — Independent Quality Reviewer**:
  * **Deliverables**: Chấm 100-point rubric (`vgn-quality-standard-v2.md`), kiểm tra Category Minimums & Critical Hard-Fail, ghi `evidenceReferences` & `confidence`, fallback `MANUAL_REVIEW` khi `UNVERIFIABLE`.
* **7C.7 — Quality Improvement Loop & Budget Gate (Backend Orchestration)**:
  * **Deliverables**: Diagnose -> Identify affected dependencies -> Regenerate only affected assets -> Preserve old attempts/versions -> Re-render & rerun QC + Reviewer (`maxRevisionRounds = 3`, stall detection, invalidate old approval).
  * **Balanced Budget Acceptance Tests**: Budget exceeded -> `STOP`; No silent expensive fallback; Bounded retry; Unknown actual cost -> `UNKNOWN`; Explicit user approval trước khi vượt budget.

---

## Phase 7D — Dashboard (Preview, Review & Approval)
* **Deliverables**: UI hiển thị Job/Scene status, Preview video, `QualityReviewReport`, Cost Ledger, nút Retry Scene, và **Human Approval** (`APPROVED` chỉ gắn với đúng `video_version` + `script_version` + `qc_report_id`). Dashboard không chứa business logic của Revision Loop.

---

## Phase 7E — Facebook Publishing *(Optional — Ngoài MVP)*
* Chỉ bật khi đạt `PRODUCTION_ELIGIBLE` và có `explicit user enablement`.

---

## Quy chuẩn Review Gate & Tiêu chí Nâng cao (Final Hardening)

### 1. Cấu trúc Review Gate bắt buộc cho mọi Phase / Sub-phase
* Mọi Phase/Sub-phase chỉ được chuyển tiếp khi có đủ: `Deliverables`, `Dependencies`, `Automated Test Evidence`, `Manual Review Evidence` (nếu cần), `Acceptance Criteria`, `Failure Conditions`, và **xác nhận Review Gate của người dùng** (không tự động chuyển Phase chỉ vì test PASS).

### 2. Làm rõ Phase 7B.1 & 7B.2
* **7B.1**: Tách 3 mức: `Mock Provider Development` (`VERIFIED`) -> `Real LLM Content Validation` (`NOT VERIFIED`) -> `Production Quality Approval`. Không coi 7B.1 hoàn tất chất lượng nội dung khi chưa có LLM thật.
* **7B.2 (Storyboard Acceptance Criteria)**: Mọi đoạn thoại quan trọng được thể hiện; cảnh có hành động cụ thể khớp cảm xúc; đủ camera, composition, duration; giữ đúng Concept A; truy ngược đúng `script_version_id`; có Manual Review Evidence.

### 3. Làm rõ Phase 7C.2 (Animation — 10 hành động) & 7C.4 (Audio)
* **7C.2**: Mỗi hành động trong 10 hành động MVP phải có test riêng: `geometry integrity`, `joint continuity`, `no NaN`, `no abnormal jitter`, `motion continuity`, `proportion consistency`, `action appropriateness`, kèm frame/video evidence & Human Review (không tuyên bố 0% distortion khi chưa đo).
* **7C.4 (Audio)**: Kiểm tra `Integrated LUFS` (`~ -14 LUFS`), `True Peak` (`< -1.0 dBTP`), `no clipping`, `voice/music balance`, `voice completeness`, và `Manual listening review` (không dùng loudness làm bằng chứng cảm xúc giọng đọc).

### 4. Làm rõ Phase 7C.5–7C.7 & 7D Release Gate
* **7C.5–7C.7**: Automated QC chỉ đo lường xác định; Independent Reviewer đánh giá độc lập; Improvement Loop lưu `issueHistory` & `categoryScoreHistory`; Hard-Fail luôn chặn; Stall detection không chỉ dựa vào overall score; Budget Gate chạy trước mọi provider call.
* **7D Release Gate**: Tách **Quality Approval** khỏi **Production License Eligibility** — chỉ phát hành thương mại khi có Human Approval hợp lệ, khớp `ScriptVersion` + `VideoVersion` + `QcReport`, không Hard-Fail, toàn bộ asset bắt buộc đạt `PRODUCTION_ELIGIBLE`, và không tái sử dụng approval cũ.

---

## Đồng bộ Final Consistency (14 Bảng)
* Phase 7C/7D mở rộng từ 9 bảng Phase 7A lên **14 bảng** (bổ sung `video_versions`, `revision_attempts`, `provider_usage_records`, `asset_records`, `video_asset_usages`) qua migration `0004` có preflight & failure injection tests.
