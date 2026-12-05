# 14. Review Gate 1 — Đối chiếu Thiết kế, Tính khả thi & Quyết định cần chốt

> **Trạng thái**: Chờ người dùng phê duyệt (`REVIEW_GATE_1_PENDING`).
> **Cam kết giai đoạn**: Không viết code, không cài package, không tạo database, không tự ý thay đổi các quyết định sản phẩm đã chốt.

---

## 1. Đối chiếu Yêu cầu Sản phẩm

| Yêu cầu sản phẩm | Trạng thái trong `docs/` & `.agents/` | Tài liệu / Skill liên quan |
|---|---|---|
| Người dùng nhập chủ đề hoặc ý tưởng | **Đã đáp ứng (thiết kế)** | [01-product-requirements.md](01-product-requirements.md), [03-content-engine.md](03-content-engine.md) |
| AI tự viết kịch bản tiếng Việt | **Đã đáp ứng (thiết kế)** — gồm công thức 5 nhịp (`0–3s`, `3–8s`, `8–15s`, `15–21s`, `21–24s`) | [03-content-engine.md](03-content-engine.md), `vietnamese-reels-script` |
| AI chia nội dung thành các cảnh | **Đã đáp ứng (thiết kế)** — 5–7 cảnh linh hoạt theo nhịp thoại | [04-storyboard-engine.md](04-storyboard-engine.md), `consistent-cartoon-storyboard` |
| AI tạo hình ảnh hoạt hình người que trắng đen | **Đã đáp ứng (thiết kế + mascot Concept A)** | [05-image-engine.md](05-image-engine.md), `assets/characters/concepts/character-profile.md` |
| Nhân vật nhất quán giữa các cảnh | **Đã đáp ứng (quy tắc bất biến Concept A)** — cần PoC kiểm chứng model ảnh | `assets/characters/concepts/character-consistency-rules.md` |
| AI tạo giọng đọc tiếng Việt, ưu tiên nữ miền Nam | **Đã đáp ứng (thiết kế + quy trình audition)** — chưa audition thực tế | [06-voice-engine.md](06-voice-engine.md), `vietnamese-voiceover-subtitles` |
| AI tạo phụ đề tiếng Việt đồng bộ với giọng đọc | **Đã đáp ứng (thiết kế)** — bắt buộc timestamp thực tế, cấm chia đều | [06-voice-engine.md](06-voice-engine.md) |
| Tự động dựng video có chuyển cảnh, hiệu ứng và nhạc nền | **Đã đáp ứng (thiết kế)** — FFmpeg/Remotion + cổng QC tự động | [07-video-rendering-engine.md](07-video-rendering-engine.md), `reels-rendering-quality-control` |
| Đầu ra MP4, 9:16, `1080×1920`, `30 fps`, H.264, AAC | **Đã đáp ứng (thiết kế)** | [01-product-requirements.md](01-product-requirements.md), [07-video-rendering-engine.md](07-video-rendering-engine.md) |
| Thời lượng mục tiêu ~24s (`20–34s` linh hoạt), không cắt lời thoại | **Đã đáp ứng (thiết kế)** | [03-content-engine.md](03-content-engine.md), `vietnamese-reels-script` |
| Người dùng xem trước và duyệt video | **Đã đáp ứng (thiết kế)** — có cổng `PENDING_HUMAN_APPROVAL` | [02-system-architecture.md](02-system-architecture.md), [07-video-rendering-engine.md](07-video-rendering-engine.md) |
| Tham chiếu phong cách `videos/video-example.mp4`, không sao chép nội dung | **Đã đáp ứng (phân tích thực tế)** | [13-reference-video-analysis.md](13-reference-video-analysis.md) |

---

## 2. Đánh giá Tính khả thi Kỹ thuật (Chưa giả định trước khi PoC)

1. **Tạo ảnh & Giữ nhân vật Concept A nhất quán**:
   * *Khả thi*: Cao nếu dùng model hỗ trợ reference image / character consistency tốt với nét vẽ tối giản đen trắng.
   * *Cần kiểm chứng*: Nhiều model ảnh có xu hướng tự thêm bóng xám, nền 3D hoặc đổi tỷ lệ đầu/tay giữa 5–7 cảnh. Bắt buộc chạy PoC 6 cảnh liên tiếp.
2. **TTS tiếng Việt (nữ miền Nam)**:
   * *Khả thi*: Trung bình–Cao qua các cloud TTS hỗ trợ tiếng Việt, nhưng chất lượng giọng **nữ miền Nam tự nhiên** và **quyền sử dụng thương mại** khác nhau rất lớn giữa các nhà cung cấp.
   * *Cần kiểm chứng*: Audition 2–3 provider với đoạn văn mẫu Vạn Góc Nhìn.
3. **Phụ đề đồng bộ giọng đọc**:
   * *Khả thi*: Cao nếu dùng word-level timestamps từ TTS hoặc forced alignment / STT alignment.
   * *Cần kiểm chứng*: Đảm bảo giữ nguyên dấu thanh tiếng Việt và không bị sai chính tả đồng âm khi align.
4. **Công nghệ dựng video**:
   * *Khả thi*: Rất cao. Máy hiện tại đã có sẵn `ffmpeg.exe` và `ffprobe.exe` (đã xác minh). FFmpeg đáp ứng tốt ghép ảnh/clip, pan/zoom, render chữ/ASS, mix nhạc nền và chạy QC (`blackdetect`, `volumedetect`).
5. **Phần cứng & Chi phí vận hành**:
   * Nếu dùng **Cloud API** (LLM + Image Gen + TTS) + **FFmpeg local** để dựng video: máy hiện tại hoàn toàn đủ chạy nhẹ nhàng; chi phí vận hành tính theo từng video (tập trung ở Image Gen / I2V nếu bật, và TTS).
   * Nếu chạy **model tạo ảnh / I2V local**: đòi hỏi GPU VRAM lớn (thường ≥ 12–24 GB), chưa được kiểm chứng trên máy hiện tại.

---

## 3. Các thiếu sót, mâu thuẫn & Rủi ro kỹ thuật

### 3.1. Yêu cầu còn thiếu (chưa có cấu hình/tài sản thực tế)
* Chưa có file **Style Profile cấu hình phiên bản hóa** (đang chờ duyệt `13-reference-video-analysis.md`).
* Chưa có **Voice Profile** được audition và duyệt.
* Chưa có **kho/nguồn nhạc nền** kèm metadata bản quyền thương mại.
* Chưa có kết quả **PoC** cho Image Gen, TTS nữ miền Nam và Alignment.

### 3.2. Điểm mâu thuẫn cần làm rõ
1. **Thuần đen trắng (Concept A) vs Ánh sáng vàng-trắng của video mẫu**:
   * `Concept A` quy định **chỉ đen (`#000000`) và trắng (`#FFFFFF`), không màu khác**.
   * `videos/video-example.mp4` dùng nền xám-đen trầm có **ánh sáng điểm nhấn vàng-trắng ấm**.
   * Cần chốt rõ phạm vi áp dụng màu cho bối cảnh.
2. **Ghi chú cũ trong `consistent-cartoon-storyboard/SKILL.md`**:
   * Dòng 11 vẫn nhắc concept cũ *"blue hoodie"* (áo hoodie xanh) dù có câu rào ưu tiên quyết định của người dùng. Cần đồng bộ bỏ hẳn tham chiếu áo hoodie xanh khi cập nhật `StyleProfile`.

### 3.3. Rủi ro kỹ thuật chính
* **Rủi ro giọng đọc**: Phát âm sai từ vay mượn/tên riêng, ngữ điệu máy móc hoặc không phải giọng miền Nam chuẩn.
* **Rủi ro nhất quán hình ảnh**: Tay/chân stickman bị biến dạng hoặc nét vẽ dày/mỏng không đều qua các cảnh.
* **Rủi ro phụ đề**: Font không hỗ trợ đủ dấu tiếng Việt khi render FFmpeg, hoặc sai chính tả đồng âm.

---

## 4. Quyết định cần Người dùng xác nhận trước khi sang Phase tiếp theo

1. **Màu sắc bối cảnh**: Toàn bộ video (nhân vật + bối cảnh) sẽ **thuần đen trắng 100%** theo Concept A, hay **nhân vật đen trắng trên nền tối có điểm nhấn sáng ấm nhẹ** như `video-example.mp4`?
2. **Bố cục khung hình**: Dùng **letterbox 16:9 nền đen** (tiêu đề trên, phụ đề dưới như video mẫu) hay **full-screen 9:16**?
3. **Mức chuyển động ở MVP**: Dùng **ảnh tĩnh + pan/zoom/chuyển cảnh FFmpeg** trước, hay **Image-to-Video (4s/cảnh)** ngay từ đầu?

---

## 5. Đề xuất thứ tự triển khai tiếp theo (sau khi được duyệt)
1. Chốt **Style Profile v1** (từ 3 quyết định trên).
2. Chạy **PoC 1 — Voice Audition** (chọn giọng nữ miền Nam + kiểm tra alignment phụ đề).
3. Chạy **PoC 2 — Image Consistency** (test 6 cảnh Concept A giữ nguyên nét vẽ & tỷ lệ).
4. Bắt đầu **Phase 1** (khởi tạo khung TypeScript `strict: true`, domain, state machine, `ContentEngine` & `StoryboardEngine`).
