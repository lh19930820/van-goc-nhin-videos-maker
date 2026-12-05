# 08. Testing Strategy & Verification Plan

> **Tham chiếu**: [van-goc-nhin-product-rules.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/.agents/rules/van-goc-nhin-product-rules.md) (Mục 5, 6)

---

## 1. Nguyên tắc kiểm thử
* Mọi logic nghiệp vụ, validate ranh giới, state machine, retry/idempotency, tính toán thời lượng, đồng bộ phụ đề và QC đầu ra đều phải có test tự động.
* **Mocks & fixtures chỉ được phép tồn tại trong test hoặc chế độ demo/dev có nhãn rõ ràng**, tuyệt đối không lọt vào luồng production.
* Không kết luận một thư viện TTS, Alignment hoặc Image Gen hoạt động tốt chỉ dựa trên tài liệu quảng cáo — phải có bài test PoC với dữ liệu tiếng Việt và phong cách thực tế.

---

## 2. Các tầng kiểm thử phần mềm

### 2.1. Unit Tests (Domain & Validation)
* **Schema & Config Validation**:
  * Từ chối cấu hình thiếu `voiceProfile`, `styleProfile`, hoặc dùng giá trị rỗng/sai kiểu.
  * Từ chối output từ `LlmProvider` thiếu trường bắt buộc trong `vietnamese-reels-script`.
* **Subtitle & Timing Rules**:
  * Kiểm tra tách cụm phụ đề giữ nguyên dấu tiếng Việt và độ dài dòng hợp lý.
  * Từ chối timestamp âm, timestamp vượt quá độ dài audio, hoặc các dòng phụ đề chồng chéo thời gian.
  * Đảm bảo không cắt bớt câu thoại khi thời lượng vượt 24s.
* **Job State Machine & Idempotency**:
  * Đảm bảo chuyển trạng thái hợp lệ, không nhảy cóc qua bước QC hoặc Human Approval trước khi publish.
  * Đảm bảo chạy lại cùng `idempotencyKey` không tạo job/asset/post trùng lặp.
  * Kiểm tra retry có giới hạn (`maxRetries`) và bảo toàn kết quả các bước upstream thành công khi resume.

### 2.2. Integration Tests (Adapters & Rendering Pipeline)
* **Adapter Contract Tests**:
  * Kiểm tra từng adapter (`TtsProvider`, `ImageGenerationProvider`, `SpeechAlignmentProvider`, `VideoRenderer`, `PublishingProvider`) xử lý rõ ràng timeout, HTTP error, payload lỗi, file rỗng — không nuốt lỗi.
* **FFmpeg Render + QC Integration Tests** (chạy với fixture media thật trong test suite):
  * Render ra MP4 thật `1080×1920`, `30 fps`, `H.264`, `AAC` và chạy bộ QC thật (`ffprobe`, `blackdetect`, `volumedetect`).
  * Kiểm tra tình huống lỗi cố ý: thiếu file ảnh cảnh, file audio bị mute hoàn toàn, hoặc phụ đề vượt thời lượng -> bộ QC phải trả `FAIL` và **không** promote file tạm sang final output.

### 2.3. PoC Kiểm chứng công nghệ (Bắt buộc trước khi khóa kiến trúc provider)
Thực hiện thử nghiệm thực tế trên 1–2 chủ đề tiếng Việt của Vạn Góc Nhìn:
1. **PoC TTS tiếng Việt (nữ miền Nam)**: Xuất sample nghe thử, kiểm tra phát âm tiếng Việt & đánh dấu duyệt của người dùng.
2. **PoC Alignment tiếng Việt**: Đối chiếu file SRT/ASS sinh ra với file audio thực để xác nhận độ lệch thời gian nằm trong ngưỡng chấp nhận được.
3. **PoC Image Style & Character Consistency**: Sinh thử chuỗi 6 cảnh từ cùng một `CharacterProfile` & `StyleProfile` để người dùng đánh giá mức độ gần với `videos/video-example.mp4` và sự nhất quán nhân vật.
4. **PoC Motion**: So sánh phương án `Static 2D + FFmpeg/Remotion Motion` vs `Image-to-Video (4s/clip)` về chất lượng, độ méo hình, thời gian và chi phí.

### 2.4. End-to-End Acceptance Checklist (Mỗi Reel)
Trước khi cho phép Export/Publish, người dùng có thể xác minh:
- [ ] Kịch bản nguyên bản, đúng tinh thần Vạn Góc Nhìn, không lỗi chính tả.
- [ ] Giọng nữ miền Nam (đã duyệt) rõ, tự nhiên, không phát âm sai nặng.
- [ ] Phụ đề khớp từng nhịp nói, đúng chính tả, nằm trong vùng an toàn Reels.
- [ ] Nhân vật nhất quán qua mọi cảnh, phong cách gần video mẫu, không sao chép tài sản/watermark ngoài.
- [ ] Nhạc nền hợp lệ bản quyền, nhỏ hơn giọng đọc, không clipping.
- [ ] QC Report toàn bộ `PASS` (hoặc `WARN` đã được người dùng chấp nhận).
