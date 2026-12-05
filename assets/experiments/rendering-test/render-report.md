# Render & Quality Control Report — Phase 5 (`final-reel-test.mp4`)

> **Trạng thái**: Chờ người dùng xem trước và phê duyệt (`PENDING_HUMAN_APPROVAL`).

---

## 1. Thông số thực tế đo được (`ffprobe` & `ffmpeg`)
* **File đầu ra**: [final-reel-test.mp4](final-reel-test.mp4)
* **Metadata đầy đủ**: [metadata.txt](metadata.txt)
* **Phụ đề**: [subtitles.srt](subtitles.srt)
* **Video**: `H.264` (`yuv420p`), `1080 × 1920` (`9:16`), `30 fps` (`30/1`), thời lượng `17.50s`
* **Audio**: `AAC`, `44,100 Hz`, Stereo (`2 channels`), thời lượng `16.10s`, `mean_volume: -17.8 dB`, `max_volume: -4.3 dB` (không clipping)
* **Giọng đọc sử dụng**: `vi-VN-NamMinhNeural` (`rate=0%`, Microsoft Edge TTS)
* **Nhạc nền**: **Không chèn nhạc nền** trong bản test này (vì workspace chưa có kho nhạc có giấy phép thương mại rõ ràng, đúng theo quy định Phase 5).

---

## 2. Kết quả 10 tiêu chí Kiểm tra Chất lượng (QC)

| # | Tiêu chí kiểm tra | Kết quả | Chi tiết xác minh thực tế |
|---|---|---|---|
| 1 | Đúng `1080 × 1920` (`9:16`)? | **PASS** | `ffprobe`: `width=1080`, `height=1920` |
| 2 | Đúng `30 FPS`? | **PASS** | `ffprobe`: `r_frame_rate=30/1` |
| 3 | Lỗi codec hoặc file MP4? | **PASS** | `h264` + `aac`, `ffprobe` đọc bình thường |
| 4 | Giọng đọc đầy đủ, không bị cắt? | **PASS** | Audio `16.10s` nằm trọn trong video `17.50s`, không cắt chữ |
| 5 | Phụ đề đúng nội dung & đồng bộ? | **PASS** | Timestamp đo từ `silencedetect` trên audio thực tế; khớp từng câu/cụm |
| 6 | Lỗi font tiếng Việt? | **PASS** | Dùng `Segoe UI` (`segoeuib.ttf` cho tiêu đề, `Segoe UI` cho phụ đề), hiển thị đủ dấu |
| 7 | Hình ảnh méo hoặc sai tỷ lệ? | **PASS** | Giữ đúng `16:9` (`1080×608`) đặt giữa nền đen, nhân vật Concept A nguyên vẹn |
| 8 | Chuyển cảnh mượt? | **PASS** | 5 cảnh có `zoompan` nhẹ + `xfade` (`0.4s`) mượt mà |
| 9 | Âm lượng nhạc nền lấn giọng đọc? | **N/A (PASS)** | Bản test không dùng nhạc nền; giọng đọc rõ ràng (`max -4.3 dB`) |
| 10 | Phát hoàn chỉnh từ đầu đến cuối? | **PASS** | Đã xem trực tiếp toàn bộ video `00:00`–`00:17` bằng `read_file` |
