# 07. Video Rendering & Quality Control Engine

> **Skill tham chiếu**: [reels-rendering-quality-control/SKILL.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/.agents/skills/reels-rendering-quality-control/SKILL.md)

---

## 1. Nhiệm vụ
Hợp nhất tài sản hình ảnh/clip cảnh, giọng đọc tiếng Việt, phụ đề đồng bộ, tiêu đề mở đầu và nhạc nền bản quyền thành file MP4 hoàn chỉnh, sau đó chạy bộ kiểm tra chất lượng (**QC**) trước khi trình người dùng xem trước và phê duyệt.

---

## 2. Thông số xuất mặc định (Configurable Render Profile)
Không rải hằng số render rải rác trong code; mọi thông số lấy từ `RenderProfile` và `StyleProfile`:
* **Tỷ lệ khung hình**: `9:16`
* **Độ phân giải**: `1080 × 1920` (nâng chuẩn Full HD so với bản tham chiếu tải về `720 × 1280`)
* **Frame rate**: `30 fps`
* **Container**: `MP4`
* **Video codec**: `H.264` (`yuv420p`, progressive)
* **Audio codec**: `AAC` (`44.1 kHz` hoặc `48 kHz`, stereo, ≥ 128 kbps)
* **Thời lượng**: Mục tiêu ~24 giây, **tính theo tổng thời lượng lời đọc + khoảng đệm đầu/cuối hợp lý** (không cắt lời thoại).

---

## 3. Quy trình dựng Timeline & Render
1. **Kiểm tra đủ đầu vào**: Storyboard đã duyệt, đủ file ảnh/clip cho mọi cảnh, audio voiceover hợp lệ, phụ đề có timestamp hợp lệ, `StyleProfile` & `BrandConfig`, và file nhạc nền có metadata bản quyền. Thiếu bất kỳ thành phần nào -> **báo blocker ngay, không tự sinh dữ liệu giả**.
2. **Dựng Timeline theo thời gian audio thực tế**:
   * Mốc `in/out` của từng cảnh được neo trực tiếp theo ranh giới các câu/cụm lời đọc trong `VoiceEngine` (không dùng số giây cứng).
   * Áp dụng bố cục đã duyệt (ví dụ theo video mẫu: nền đen, tiêu đề phía trên, khung tranh 16:9 `1080×608` ở giữa, phụ đề ngay dưới khung tranh, chừa ~27% khoảng an toàn bên dưới cho Facebook Reels UI).
3. **Chuyển động & Chuyển cảnh**:
   * Áp dụng motion nhẹ (pan/zoom hoặc clip I2V 4s) và chuyển cảnh mượt phù hợp nhịp chiêm nghiệm.
4. **Render chữ tại thời điểm dựng video**:
   * Render tiêu đề + phụ đề (kèm hiệu ứng đổ bóng/viền nếu cần theo `StyleProfile`) trực tiếp bằng engine dựng (ví dụ FFmpeg `drawtext`/ASS hoặc Remotion) để bảo đảm sắc nét và chuẩn dấu tiếng Việt.
5. **Phối trộn âm thanh (`Audio Mixing`)**:
   * Giọng đọc luôn là lớp chính nổi rõ; áp dụng ducking/giảm âm lượng nhạc nền phù hợp.
   * Chuẩn hóa loudness mục tiêu (~ `-14 LUFS` như video mẫu, peak `< -1.0 dBTP` để không clipping).
6. **Render vào đường dẫn tạm (`tempOutputPath`)**:
   * Tuyệt đối không ghi đè/đánh dấu thành công trước khi QC hoàn tất.

---

## 4. Cổng kiểm tra chất lượng tự động (Automated QC Gate)
Chạy ngay trên file `tempOutputPath` sau khi render và xuất `QcReport` (`PASS` / `WARN` / `FAIL` cho từng mục):

| Nhóm kiểm tra | Điều kiện đạt (`PASS`) |
|---|---|
| Tính toàn vẹn file | File tồn tại, dung lượng > 0, `ffprobe` đọc được không lỗi |
| Thông số kỹ thuật | Đúng `1080×1920`, `9:16`, `30 fps`, `H.264`, có luồng audio `AAC` |
| Thời lượng | Khớp `audioDuration` trong ngưỡng sai số cho phép, không bị cắt cụt cuối câu |
| Âm thanh | Có luồng audio nghe được, không im lặng toàn phần, peak không clipping (`< 0 dBFS`), voice > music |
| Hình ảnh liên tục | Đủ tài sản cho mọi cảnh; phát hiện cảnh đen bất thường (`blackdetect`) hoặc khung hình đứng bất thường (`freezedetect`) ngoài thiết kế |
| Đồng bộ phụ đề | Mọi timestamp phụ đề `>= 0` và `<= videoDuration`, thứ tự tăng dần, không chồng lấn |
| Tuân thủ bản quyền | Có record `provenance` & `license` cho nhạc nền và asset sinh ra; không có watermark nguồn ngoài (`"Ngẫm"`) |

* **Chính sách Promote**: Chỉ chuyển file từ `tempOutputPath` sang `finalOutputPath` khi tất cả check bắt buộc đều `PASS`. Nếu có `FAIL`, giữ log/tài sản trung gian để debug và chuyển trạng thái job về `FAILED_QC`.
* **Cổng con người**: Sau khi `PASS` QC, job chuyển sang `PENDING_HUMAN_APPROVAL` để người dùng xem trước video, kiểm tra nghe-nhìn thực tế và quyết định Duyệt / Yêu cầu sửa.
