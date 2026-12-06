# Production Workflow — Quy trình 16 bước (Quality-First 2.0 — Final Consistent)

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Không viết code, không đổi công nghệ đã khóa).*

---

## 1. Phân tách Trạng thái 7 Tầng (Không gom chung enum)
* **Job**: `PENDING` | `RUNNING` | `QC_RUNNING` | `REVIEWING` | `NEEDS_IMPROVEMENT` | `PENDING_HUMAN_REVIEW` | `PENDING_HUMAN_APPROVAL` | `APPROVED` | `EXPORTING` | `RELEASED` | `HARD_REJECTED` | `FAILED` | `CANCELLED`
  * *Transition Export*: `APPROVED` -> kiểm tra `PRODUCTION_ELIGIBLE` -> `EXPORTING` -> `RELEASED` (nếu export thất bại, **không** chuyển `RELEASED`; không tự động `APPROVED` hoặc `RELEASED`).
* **Automated QC (`qc_reports`, `report_type = 'AUTOMATED_QC'`)**: `AUTOMATED_PASS` | `AUTOMATED_FAIL` | `WARNING` | `MANUAL_REVIEW` *(không tự tạo `APPROVED`)*.
* **AI Independent Reviewer (`qc_reports`, `report_type = 'AI_INDEPENDENT_REVIEW'`)**: `PASS` | `NEEDS_IMPROVEMENT` | `HARD_REJECTED` | `PENDING_HUMAN_REVIEW` *(khi thiếu evidence hoặc confidence thấp — không dùng `MANUAL_REVIEW` cho AI Reviewer)*.
* **Human Review (`qc_reports`, `report_type = 'HUMAN_REVIEW'`)**: `PASS` | `NEEDS_IMPROVEMENT` | `HARD_REJECTED` *(không tự quyết định `APPROVED`)*.
* **Human Approval (`approval_records.decision`)**: `APPROVED` | `REJECTED` *(liên kết chặt `script_version_id`, `video_version_id`, `qc_report_id`)*.
* **Revision**: `IMPROVING` | `STALLED` | `MAX_ROUNDS_EXCEEDED` | `RESOLVED` | `FAILED`.
* **Export Status (`video_versions.export_status`)**: `NOT_EXPORTED` | `EXPORTING` | `EXPORT_FAILED` | `RELEASED`.
* **License Eligibility**: `INTERNAL_TEST` | `PRODUCTION_ELIGIBLE` | `BLOCKED` *(`APPROVED` không đồng nghĩa `PRODUCTION_ELIGIBLE`)*.

---

## 2. Quy trình 16 bước chi tiết

| Bước | Input -> Output | Công nghệ & Trạng thái | Xử lý lỗi & Acceptance Criteria | Gate |
|---|---|---|---|---|
| **1. Topic Input** | Chủ đề -> `JobRequest` | Zod + Node.js (`VERIFIED`) | Schema check; từ chối rỗng | Auto |
| **2. Content Research** | `JobRequest` -> `ResearchNotes` | `LlmProvider` (`PROPOSED`) | Timeout -> retry 1 lần; có nguồn nếu nêu số liệu | Auto |
| **3. Script Generation** | Chủ đề -> `ScriptDraft` (5 nhịp) | `LlmProvider` + `vgn-script-v1.1` (`PARTIALLY_VERIFIED`) | Bounded retry; valid `ScriptContentSchema` | Auto |
| **4. Script Validation** | `ScriptDraft` -> `ValidatedScript` | `ScriptQualityValidator` (`VERIFIED`) | `VALIDATION_ERROR` -> `BLOCK`; `QUALITY_WARNING` chỉ tiếp tục nếu đạt blocking criteria; không tạo Storyboard trước khi qua validation | **Bắt buộc** |
| **5. Storyboard** | `ValidatedScript` -> `Storyboard` (5–6 cảnh) | `LlmProvider` (`PROPOSED`) | Map 1-1 thoại & `animationMode` | Auto |
| **6. Character & Asset Gen** | `Storyboard` + `official-character-reference.jpg` -> Ảnh `16:9` | `ImageGenerationProvider` (`PARTIALLY_VERIFIED`) | `429` -> dừng scene, retry riêng scene; không chữ/watermark | Auto |
| **7. Animation Gen** | Ảnh cảnh -> Clip `16:9` `30fps` | **2D Rig** (`PARTIALLY_VERIFIED`) / **AI I2V** (`BLOCKED`) | Chỉ kiểm tra geometry/frame; không cam kết 0% méo khi chưa test | Auto |
| **8. Voice Generation** | `narration_vi` -> `voice.mp3` | **Edge TTS `vi-VN-NamMinhNeural` `rate=0%`** (`PARTIALLY_VERIFIED`) | Lỗi `1006` -> retry `<= 3` lần; `ffprobe` đọc được | Auto |
| **9. Subtitle Alignment & Gen** | `voice.mp3` + `subtitle_text` -> `subtitles.srt` | **Forced Alignment** (`PROPOSED`) + **Manual Adjustment** (`PROPOSED`) | Giữ nguyên nội dung & dấu tiếng Việt `ScriptVersion`; không thiếu/thêm câu; timestamp trong audio; confidence thấp/thiếu evidence -> `MANUAL_REVIEW`; ASR != Forced Alignment | Tùy chọn |
| **10. Music Selection** | Mood -> `music.mp3` + `license_evidence` | `MusicLibraryProvider` (`BLOCKED`) | Thiếu license -> `INTERNAL_TEST` (không nhạc) | Auto |
| **11. Video Composition** | Clips + `voice.mp3` + `subtitles.srt` -> `temp-reel.mp4` | **FFmpeg** (`VERIFIED`) | Chỉ tổng hợp/mix/subtitles (không phải character animation) | Auto |
| **12. Automated QC** | `temp-reel.mp4` -> `QcReport` (10 nhóm) | `ffprobe` + `ffmpeg` (`PARTIALLY_VERIFIED`) | `AUTOMATED_FAIL` chặn ngay; `MANUAL_REVIEW` khi cần; không tự tạo `APPROVED` | Auto |
| **13. Independent Quality Review** | `temp-reel.mp4` + `QcReport` + Evidence -> `QualityReviewReport` | `IndependentReviewer` (`PROPOSED`) | Chấm 7 category (100đ), kiểm tra Minimum & Hard-Fail; thiếu evidence/confidence thấp -> `PENDING_HUMAN_REVIEW` | Auto |
| **14. Quality Improvement Loop** | `QualityReviewReport` -> Targeted Revision | Backend Orchestrator (`PROPOSED`) | `maxRevisionRounds = 3`; chỉ sửa thành phần lỗi; stall detection; không tự `APPROVE` | Auto |
| **15. Human Approval** | `temp-reel.mp4` + `QualityReviewReport` + `QcReport` -> `ApprovalRecord` | Dashboard (`PROPOSED`) | Khớp `script_version_id`, `video_version_id`, `qc_report_id` | **Bắt buộc** |
| **16. Export (Release Gate)** | Video `APPROVED` -> `final-reel.mp4` | Storage (`VERIFIED`) | Chỉ chuyển `RELEASED` khi `APPROVED` + `PRODUCTION_ELIGIBLE` + file tồn tại/đọc được/checksum hợp lệ; lỗi ghi `EXPORT_FAILED` & retry không ghi đè bản `RELEASED` | **Bắt buộc** |

---

## 3. Bảng đối chiếu Cross-Document (`Workflow -> DB -> Roadmap -> Evidence`)

| Workflow Step | Database Table | Roadmap Phase | Acceptance Evidence |
|---|---|---|---|
| 1. Topic Input | `reel_jobs` | 7A (`VERIFIED`) | Zod validation + `idempotency_key` |
| 2–4. Research, Script, Validation | `script_versions`, `provider_usage_records` | 7B.1 (`VERIFIED` code / `NOT VERIFIED` real LLM) | `ScriptContentSchema` + `ScriptQualityValidator` (`Bắt buộc`) |
| 5–6. Storyboard & Visual Assets | `scene_records`, `scene_attempts`, `asset_records` | 7B.2, 7C.3 (`PROPOSED`) | Segment mapping, Concept A, `16:9`, Manual review |
| 7. Animation (10 actions) | `scene_attempts`, `asset_records` | 7C.1–7C.2 (`PARTIALLY_VERIFIED`) | Geometry, joint/motion continuity, no jitter, frame evidence |
| 8–9. Voice & Subtitles | `audio_assets`, `asset_records` | 7B.3 (`PARTIALLY_VERIFIED`) | Decode, loudness, diacritics, sync evidence, `MANUAL_REVIEW` fallback |
| 10–11. Music & Composition | `video_versions`, `video_asset_usages` | 7C.4 (`VERIFIED` FFmpeg) | `ffprobe` `1080×1920` `30fps` H.264/AAC |
| 12–14. QC, Reviewer, Loop | `qc_reports`, `revision_attempts`, `provider_usage_records` | 7C.5–7C.7 (`PROPOSED`) | 10 QC checks, 100-pt rubric, `maxRevisionRounds=3` |
| 15–16. Approval & Export | `approval_records`, `video_versions`, `reel_jobs` | 7D (`PROPOSED`) | Transaction Gate + `PRODUCTION_ELIGIBLE` + `RELEASED` |
