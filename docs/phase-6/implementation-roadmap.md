# Implementation Roadmap (Phase 7+)

> **Nguyên tắc**: Triển khai từng bước nhỏ, không over-engineer, không microservices, không tự ý dùng dịch vụ trả phí. Mỗi phase/sub-phase phải đạt **Acceptance Criteria** và qua **Review Gate** trước khi chuyển bước.

---

## Phase 7A — Core Foundation (Config, DB & Domain State Machine)
* **Mục tiêu**: Xây dựng nền tảng TypeScript `strict: true`, validation, SQLite 9 bảng MVP, và Ports/Adapters.
* **Deliverables**:
  * `package.json`, `tsconfig.json` (`strict: true`), `vitest`, `zod`.
  * SQLite schema (Drizzle/Prisma) đủ **9 bảng** (`fanpage_configs`, `reel_jobs`, `script_versions`, `scene_records`, `scene_attempts`, `audio_assets`, `qc_reports`, `approval_records`, `job_event_logs`) với `ON DELETE RESTRICT` và toàn bộ unique constraints.
  * `inputHash` (`SHA-256`), `config_snapshot_json`, atomic job/scene claiming, heartbeat `15s`, stale lock `120s` recovery, scene retry invalidation, và Ports/Adapters interfaces.
* **Acceptance Criteria & Exit Gate**: `tsc --noEmit` 0 lỗi; unit tests cho schema, `inputHash`, state machine, và scene retry invalidation pass 100%.

---

## Phase 7B — Content, Storyboard, Voice & Subtitle Alignment
* **Mục tiêu**: Sinh kịch bản 5 nhịp có versioning, storyboard, giọng đọc **Edge TTS `vi-VN-NamMinhNeural` (`rate=0%`)**, và phụ đề đồng bộ.
* **Deliverables**:
  * `LlmProvider` adapter + `ContentEngine` (script versioning) + `StoryboardEngine` (`scene_records` gắn `script_version_id`).
  * `EdgeTtsAdapter` (khóa `vi-VN-NamMinhNeural`, `rate=0%`, bounded retry lỗi `1006`) + `AudioValidator` (decode, silence, checksum).
  * `SubtitleAligner` (phrase alignment thực tế) + hỗ trợ chỉnh sửa phụ đề thủ công (`Manual Subtitle Adjustment`).
* **Acceptance Criteria & Exit Gate**: Tạo được kịch bản, storyboard, `voice.mp3` hợp lệ và `subtitles.srt` chuẩn dấu tiếng Việt; integration tests pass.

---

## Phase 7C — Hybrid Animation, Composition & Automated QC (5 Sub-phases)

### 7C.1: SVG Rig Concept A
* **Mục tiêu**: Xây dựng bộ rig vector SVG chuẩn Concept A (`official-character-reference.jpg`).
* **Deliverables**: `ConceptASvgRig` (đầu tròn `1:2.5`, nét đơn `#000000`, tay bao tay, chân bán nguyệt, cụm mặt).
* **Dependencies**: Phase 7A.
* **Test cases**: Unit test kiểm tra bán kính đầu cố định, độ dài xương bất biến, không thiếu khớp.
* **Acceptance Criteria / Điều kiện chuyển**: Render được pose tĩnh sắc nét ở `1080×608`.

### 7C.2: Animation Engine & Thư viện 10 hành động MVP
* **Mục tiêu**: Điều khiển keyframe 10 hành động (`idle_breathing`, `walking`, `running`, `sitting`, `pointing`, `head_nod`, `head_turn`, `bowing`, `thinking`, `disappointed`).
* **Deliverables**: `AnimationEngine` (interpolation, easing, blink, loop) xuất chuỗi frame/clip `30 fps`.
* **Dependencies**: 7C.1.
* **Test cases**: Test mỗi hành động đủ frame, không NaN/đứt khớp.
* **Acceptance Criteria / Điều kiện chuyển**: Tạo được clip `30 fps` mượt cho cả 10 hành động.

### 7C.3: AI Image Generation Adapter
* **Mục tiêu**: Sinh bối cảnh tối + ánh sáng vàng ấm nhẹ theo `official-character-reference.jpg` qua `ImageGenerationProvider`.
* **Deliverables**: Adapter + `scene_attempts` tracking + xử lý `429` không spam.
* **Dependencies**: Phase 7A, 7B.
* **Test cases**: Contract test timeout, `429`, validation kích thước `16:9`.
* **Acceptance Criteria / Điều kiện chuyển**: Lưu đúng `input_snapshot_json` và `output_asset_path` vào `scene_attempts`.

### 7C.4: FFmpeg Composer
* **Mục tiêu**: Ghép clips 2D/AI, `voice.mp3`, `subtitles.srt`, nhạc nền (nếu có license), tiêu đề trên canvas `1080×1920` `30 fps` H.264/AAC.
* **Deliverables**: `FFmpegComposer` xuất `temp-reel.mp4` kèm `loudnorm`.
* **Dependencies**: 7B, 7C.2, 7C.3.
* **Test cases**: Render fixture end-to-end ra MP4 hợp lệ.
* **Acceptance Criteria / Điều kiện chuyển**: `ffprobe` xác nhận đúng `1080×1920`, `30 fps`, `h264`, `aac`.

### 7C.5: Automated QC (10 nhóm)
* **Mục tiêu**: Chạy tự động 10 nhóm QC theo [quality-control-spec.md](quality-control-spec.md) và xuất `QcReport` (`APPROVED` | `REJECTED` | `PENDING_REVIEW`).
* **Deliverables**: `AutomatedQcRunner` + lưu `qc_reports`.
* **Dependencies**: 7C.4.
* **Test cases**: Test cố ý lỗi (mute audio, thiếu stream, sai safe area, SRT sai timestamp) -> phải trả `AUTOMATED_FAIL` (`REJECTED`).
* **Acceptance Criteria / Điều kiện chuyển**: Chặn promote khi có `AUTOMATED_FAIL`.

---

## Phase 7D — Dashboard (Preview, Scene Retry & Export)
* **Mục tiêu**: Giao diện vận hành hiển thị tiến trình Job, trạng thái từng Scene, nút Retry từng Scene, Preview video + `QcReport`, Approval gắn đúng `video_version`, và Export MP4.
* **Quy tắc**: Không tái sử dụng Approval của video cũ khi có bản render mới.
* **Acceptance Criteria & Exit Gate**: Người dùng tự tạo job, retry 1 scene, xem trước, duyệt và export MP4 thành công.

---

## Phase 7E — Facebook Publishing *(Optional — Ngoài MVP)*
* **Mục tiêu**: Tích hợp đăng Facebook Reels tách biệt hoàn toàn.
* **Quy tắc**: Chỉ triển khai và chạy khi người dùng bật tường minh và xác minh Meta Graph API.
