# 02. System Architecture — Vạn Góc Nhìn AI Reels Factory

> **Nguyên tắc**: Tuân thủ mục 5 và mục 6 của [van-goc-nhin-product-rules.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/.agents/rules/van-goc-nhin-product-rules.md). Không viết code ở giai đoạn này; mọi thay đổi kiến trúc lớn phải được duyệt trước.

---

## 1. Kiến trúc phân lớp (Layered Architecture)

Hệ thống được thiết kế bằng **TypeScript (`strict: true`)** với ranh giới tách biệt rõ ràng, không đặt logic nghiệp vụ trong UI:

1. **Presentation / UI Layer**
   * Màn hình Setup (Style Profile, Brand, Character, Voice Audition, Music License Policy).
   * Màn hình Tạo Reel (nhập chủ đề, xem tiến trình từng bước theo Job State, xem trước video, đọc QC Report, duyệt/từ chối/tạo lại từng bước).
   * Hiển thị rõ trạng thái kết nối thật của từng provider (`CONFIGURED`, `UNVERIFIED`, `NOT_IMPLEMENTED`).
2. **API / Controller Layer**
   * Nhận request HTTP/RPC, validate toàn bộ input đầu vào bằng schema (ví dụ Zod) tại biên hệ thống.
   * Tạo/truy vấn Job với `idempotencyKey`, trả về trạng thái bất đồng bộ.
3. **Application Services / Job Orchestrator**
   * Điều phối pipeline tạo Reel (`create-vgn-reel`) qua các bước rời rạc.
   * Quản lý state machine, retry có giới hạn (`bounded retries`), và khả năng resume mà không chạy lại các bước upstream đã thành công hợp lệ.
4. **Domain Layer (Pure Business Logic)**
   * Quy tắc kiểm tra kịch bản, phân bổ nhịp cảnh, tính toán timeline từ audio thực, kiểm tra safe-area & ngưỡng QC, quy tắc idempotency.
   * Không phụ thuộc trực tiếp vào SDK của provider bên ngoài hay UI.
5. **Provider Adapters Layer (Ports & Adapters)**
   * Mọi tích hợp ngoài đi qua interface chuẩn và validate output từ provider trước khi đưa vào domain:
     * `LlmProvider` (sinh kịch bản & storyboard).
     * `ImageGenerationProvider` (+ tùy chọn `ImageToVideoProvider` nếu dùng motion AI).
     * `TtsProvider` (audition & tạo voiceover tiếng Việt).
     * `SpeechAlignmentProvider` (trích xuất word/phrase timestamps thực tế từ audio).
     * `MusicLibraryProvider` (chọn nhạc kèm license/provenance).
     * `VideoRenderer` (dựng MP4, tiêu đề, phụ đề, audio mix).
     * `StorageProvider` (lưu asset tạm, asset đã kiểm chứng, output cuối).
     * `PublishingProvider` (module **tách biệt hoàn toàn** cho Meta/Facebook Reels).
6. **Persistence & Provenance Layer**
   * Lưu `ReelJob`, `ScriptVersion`, `StoryboardVersion`, `GeneratedAsset` (kèm prompt, seed/reference, model/provider version, license/provenance), `VoiceProfile`, `StyleProfile`, `QcReport`, `ApprovalRecord`.

---

## 2. Máy trạng thái công việc (Job State Machine)

Mỗi lần sản xuất Reel là một `ReelJob` bất đồng bộ, có thể quan sát và khôi phục:

```text
DRAFT
 -> SCRIPT_GENERATING -> SCRIPT_READY (chờ duyệt nếu cần)
 -> STORYBOARD_GENERATING -> STORYBOARD_READY
 -> ASSETS_GENERATING -> ASSETS_READY
 -> VOICE_GENERATING -> VOICE_READY
 -> SUBTITLES_ALIGNING -> SUBTITLES_READY
 -> RENDERING_TEMP -> QC_RUNNING
 -> PENDING_HUMAN_APPROVAL (khi QC pass/warning)
 -> APPROVED_FOR_EXPORT
 -> [Tùy chọn tách biệt] PUBLISHING -> PUBLISHED
```

* **Trạng thái lỗi & khôi phục**:
  * Bất kỳ bước nào thất bại chuyển sang `FAILED_<STAGE>` kèm mã lỗi hành động được (không lộ secret), số lần `retryCount`, và giữ nguyên kết quả các bước trước đó.
  * **Idempotency**: Khóa chống trùng lặp theo `(jobId, stepName, inputHash)` cho bước sinh tài sản/render, và `(jobId, targetPageId, videoHash)` cho bước publish để không bao giờ tạo trùng hoặc đăng trùng lên Facebook.

---

## 3. Cấu hình phiên bản hóa (Versioned Configuration)

Không rải hằng số phong cách, voice ID, hay thông số export trong code:
* `brand.config`: Tên thương hiệu, slogan, watermark policy.
* `style-profile.vN`: Tọa độ bố cục `1080×1920`, bảng màu, phong cách nét vẽ, typography tiêu đề/phụ đề, safe margins (chỉ tạo sau khi duyệt [13-reference-video-analysis.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/docs/13-reference-video-analysis.md)).
* `character-profile.vN`: Mô tả bất biến của nhân vật và ảnh tham chiếu chuẩn (nếu dùng).
* `voice-profile.vN`: Provider, voice ID đã qua audition, tốc độ/pitch, ngày duyệt, ghi chú bản quyền thương mại.
* `render-profile.vN`: `1080×1920`, `30 fps`, `H.264`, `AAC`, target duration linh hoạt, loudness target (`~ -14 LUFS`).

---

## 4. Điểm cần kiểm chứng thực tế trước khi chốt công nghệ
Theo yêu cầu không giả định khả năng của thư viện/API khi chưa kiểm chứng, cần thực hiện PoC cho 4 khâu rủi ro cao:
1. **Vietnamese TTS (nữ miền Nam)**: Kiểm tra độ tự nhiên, phát âm dấu câu/từ vay mượn, giới hạn API và quyền sử dụng thương mại.
2. **Word/Phrase Alignment tiếng Việt**: Kiểm tra độ chính xác timestamp và bảo toàn dấu tiếng Việt.
3. **Character Consistency + Style Fidelity**: Kiểm tra khả năng giữ đúng nhân vật và nét vẽ chì/than đơn sắc + điểm nhấn sáng ấm giữa 5–7 cảnh.
4. **Chuyển động cảnh (Animation vs Pan/Zoom)**: Đánh giá chi phí, thời gian render và độ ổn định khi dùng I2V ngắn (4s/cảnh) so với 2D motion + transition trong FFmpeg/Remotion.
