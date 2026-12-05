# 09. Implementation Roadmap (Phased Delivery Plan)

> **Quy tắc làm việc (Rule 8)**: Triển khai theo từng phase nhỏ, dễ review. Dừng chờ người dùng duyệt ở cuối mỗi phase trước khi chuyển phase tiếp theo.

---

## Phase 0 — Phân tích tham chiếu, Chốt thiết kế & PoC Công nghệ *(Đang ở bước này)*
* **Mục tiêu**: Hoàn tất tài liệu chuẩn và kiểm chứng thực tế các công nghệ lõi trước khi viết code sản phẩm.
* **Công việc**:
  1. Người dùng review & duyệt [13-reference-video-analysis.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/docs/13-reference-video-analysis.md) (chốt bố cục, thiết kế nhân vật chính thức, và mức độ motion).
  2. Tạo **Style Profile & Character Profile phiên bản 1** dạng cấu hình có thể chỉnh sửa (chỉ thực hiện sau khi mục 1 được duyệt).
  3. Chạy PoC nhỏ (sandbox/script thử nghiệm) để:
     * Audition & chọn **giọng nữ tiếng Việt (ưu tiên miền Nam)** và xác minh giấy phép thương mại.
     * Kiểm chứng **Speech Alignment tiếng Việt** (word/phrase timestamps).
     * Kiểm chứng **Image Generation** giữ đúng phong cách phác thảo đơn sắc + ánh sáng ấm và nhất quán nhân vật qua 6 cảnh (và đánh giá thêm I2V nếu chọn).
* **Tiêu chí hoàn thành (Exit Criteria)**: Người dùng duyệt Style Profile, Character Profile, Voice Profile, và chốt danh sách Provider cho Phase 1.

---

## Phase 1 — Nền tảng kỹ thuật, Cấu hình & Content/Storyboard Pipeline
* **Mục tiêu**: Xây dựng khung TypeScript `strict: true`, validation tại biên, cấu hình phiên bản hóa, job persistence và 2 bước đầu (Script + Storyboard).
* **Công việc**:
  1. Khởi tạo project TypeScript (`strict: true`), lint, test runner, env/config loader có schema validation.
  2. Xây dựng Domain models (`ReelJob`, `ScriptVersion`, `StoryboardVersion`, `StyleProfile`, `CharacterProfile`, `VoiceProfile`) và Job State Machine + Idempotency.
  3. Triển khai `LlmProvider` adapter + `ContentEngine` + `StoryboardEngine` (kèm unit tests và adapter failure tests).
* **Tiêu chí hoàn thành**: Tạo được kịch bản & storyboard hợp lệ từ chủ đề đầu vào; pass toàn bộ unit tests.

---

## Phase 2 — Voice, Subtitles, Image Assets, Video Render & QC Pipeline
* **Mục tiêu**: Sinh được một video Reels MP4 (`1080×1920`, `30fps`, `H.264`, `AAC`) hoàn chỉnh bằng tiếng Việt qua pipeline thực tế.
* **Công việc**:
  1. Triển khai `TtsProvider` + `SpeechAlignmentProvider` + `VoiceEngine` (kèm kiểm tra lỗi chính tả & đồng bộ timestamp).
  2. Triển khai `ImageGenerationProvider` (và `ImageToVideoProvider` nếu được chốt ở Phase 0) + lưu provenance.
  3. Triển khai `MusicLibraryProvider` kèm metadata bản quyền thương mại.
  4. Triển khai `VideoRenderer` (FFmpeg/Remotion) render ra file tạm + `QcRunner` (`ffprobe`, `blackdetect`, `freezedetect`, `volumedetect`, kiểm tra subtitle bounds) + cơ chế promote sang file cuối.
  5. Bổ sung integration tests cho render + QC failure paths.
* **Tiêu chí hoàn thành**: Chạy end-to-end tạo ra 1 Reel mẫu từ chủ đề thực tế, đạt toàn bộ QC checks và được người dùng review chất lượng nghe-nhìn.

---

## Phase 3 — Giao diện vận hành (Setup, Preview, Human Approval, Retry/Resume)
* **Mục tiêu**: Cung cấp UI/API rõ ràng cho người dùng vận hành không cần chạy CLI thủ công.
* **Công việc**:
  1. Màn hình Setup (quản lý Style/Brand/Character/Voice Audition/Music License, hiển thị trạng thái kết nối thật của từng provider).
  2. Màn hình Sản xuất Reel (nhập chủ đề, theo dõi tiến trình job theo thời gian thực, retry/resume bước lỗi, xem lại từng phiên bản kịch bản/cảnh).
  3. Màn hình Xem trước & Duyệt (`Preview Player`, `QC Report` chi tiết, nút Approve / Reject / Regenerate).
* **Tiêu chí hoàn thành**: Người dùng tự nhập chủ đề trên UI, theo dõi job, xem trước video, và duyệt/từ chối thành công.

---

## Phase 4 — Tích hợp Xuất bản Facebook Reels (Tách biệt hoàn toàn, Tùy chọn)
* **Mục tiêu**: Cho phép đăng Reel đã được người dùng duyệt lên Fanpage Vạn Góc Nhìn một cách an toàn.
* **Công việc**:
  1. Triển khai `PublishingProvider` tách rời hoàn toàn khỏi luồng sinh video.
  2. Tích hợp Meta Graph API chính thức (xác minh quyền, Page access token, cấu hình môi trường).
  3. Khóa an toàn: chỉ publish khi job ở trạng thái `APPROVED_FOR_EXPORT`, người dùng bật tường minh, và có `idempotencyKey` chống đăng trùng.
* **Tiêu chí hoàn thành**: Test sandbox/kiểm tra xác minh quyền Meta và quy trình xác nhận thủ công trước khi đăng thật.
