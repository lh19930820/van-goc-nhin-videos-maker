# Automated Quality Control Specification (Phase 6 — Upgraded)

> **Nguyên tắc**: Chạy trên `temp-reel.mp4` và các track thành phần trước khi chuyển sang `PENDING_APPROVAL` và `Export`.
> Không tuyên bố một kiểm tra tự động chứng minh được điều mà nó không thực sự đo lường.

---

## 1. Phân loại kết quả QC (4 mức)
* **`AUTOMATED PASS`**: Đo lường tự động đạt ngưỡng cấu hình.
* **`AUTOMATED FAIL`**: Lỗi kỹ thuật/ràng buộc cứng — **chặn promote**, giữ log để sửa hoặc retry scene.
* **`WARNING`**: Cần lưu ý (ví dụ: không có nhạc nền, hoặc chỉ số gần ngưỡng) — cho phép tiếp tục nếu người dùng chấp nhận.
* **`MANUAL REVIEW`**: Hệ thống tự động không đủ căn cứ kết luận chắc chắn — bắt buộc hiển thị để người dùng kiểm tra trực tiếp ở bước Preview & Approval.

---

## 2. Chi tiết 10 nhóm kiểm tra QC

### Nhóm 1 — Định dạng & Độ phân giải (`Video Format`)
* **Đo lường**: `ffprobe` trên `temp-reel.mp4`.
* **`AUTOMATED PASS`**: `width === 1080`, `height === 1920`, `display_aspect_ratio === 9:16`, `r_frame_rate === 30/1`, `codec_name === h264`, `pix_fmt === yuv420p`.
* **`AUTOMATED FAIL`**: Sai bất kỳ thông số nào.

### Nhóm 2 — Âm thanh & Phối trộn (`Audio QC`)
* **Đo lường**: Kiểm tra **riêng biệt** `voiceTrack` (trước mix), `musicTrack` (nếu có), và `mixedAudio` trong MP4 bằng `ffmpeg volumedetect`, `silencedetect`, `ebur128` và decode check.
* **`AUTOMATED PASS`**:
  * `voiceTrack` & `mixedAudio` decode đầy đủ không lỗi; không im lặng toàn phần (`mean_volume > -30 dB`); không clipping (`max_volume < -0.5 dBTP`).
  * Không có khoảng lặng bất thường (`> 2.5s`) giữa các câu thoại khi kịch bản vẫn còn lời.
  * Nếu có `musicTrack`: mức loudness giọng đọc cao hơn nhạc nền tối thiểu theo ngưỡng cấu hình (ví dụ `>= 6 LUFS`).
* **`AUTOMATED FAIL`**: Mất tiếng, clipping, lỗi decode audio, hoặc nhạc nền lấn át giọng đọc.

### Nhóm 3 — Độ đầy đủ giọng đọc (`Voice Completeness`)
* **Không dùng riêng `videoDuration >= voiceDuration`** để kết luận giọng đọc đầy đủ.
* **Đo lường**:
  * Đối chiếu `voiceStart` / `voiceEnd` với timeline thực tế.
  * Đối chiếu câu cuối cùng trong `ScriptVersion.narration_vi` với kết quả nhận diện/alignment trên `voiceTrack` thực tế.
* **`AUTOMATED PASS`**: `voiceEnd` nằm trước `videoDuration`, câu cuối trong script khớp với phần kết của audio.
* **`AUTOMATED FAIL`**: Audio bị cắt cụt giữa câu hoặc thiếu câu cuối.
* **`MANUAL REVIEW`**: Nếu không có công cụ STT/alignment xác minh câu cuối.

### Nhóm 4 — Phụ đề tiếng Việt (`Subtitle QC`)
* **Đo lường**: Parser `subtitles.srt` đối chiếu với `ScriptVersion.subtitle_text` đã duyệt.
* **`AUTOMATED PASS`**:
  * Giữ nguyên nội dung và dấu tiếng Việt (không mất từ, không sai chính tả so với bản duyệt).
  * Timestamp `start >= 0`, `end <= videoDuration`, tăng dần, không chồng lấn.
  * Thời lượng hiển thị mỗi dòng nằm trong ngưỡng đọc được (ví dụ `0.6s – 5.0s`).
* **`AUTOMATED FAIL`**: Sai lệch nội dung/dấu, timestamp âm, vượt `videoDuration`, hoặc chồng lấn.

### Nhóm 5 — Hoạt ảnh nhân vật thực sự (`Animation QC`)
* **Không dùng `freezedetect` làm bằng chứng duy nhất** cho hoạt ảnh thực sự (vì camera pan/zoom cũng qua được `freezedetect`).
* **Đo lường**:
  * Phân tích chuyển động trong **vùng nhân vật (`characterBoundingBox`)** tách biệt với **chuyển động camera (`cameraMotion`)** so với ngưỡng chuyển động tối thiểu cấu hình (`minCharacterMotionThreshold`).
  * Hỗ trợ cảnh đứng yên có chủ đích nếu `Storyboard` đánh dấu `intentionalHold: true`.
* **`AUTOMATED PASS`**: Các cảnh không phải `intentionalHold` đều có chuyển động nhân vật vượt ngưỡng cấu hình.
* **`AUTOMATED FAIL`**: Cảnh yêu cầu chuyển động nhưng nhân vật hoàn toàn đứng yên (slideshow).
* **`MANUAL REVIEW`**: Khi không thể tách biệt chắc chắn chuyển động nhân vật khỏi chuyển động nền/camera bằng đo lường tự động.

### Nhóm 6 — Khung hình đen bất thường (`Black Frame QC`)
* **Đo lường**: `ffmpeg blackdetect` trên vùng hình ảnh chính `16:9` (`1080×608`), điều chỉnh ngưỡng độ sáng tối (`pixel_th` / `pic_th`) phù hợp với **nền tối xám-đen đã duyệt**.
* **`AUTOMATED PASS`**: Cho phép nền tối và vùng bóng tối có chủ đích; không có khung hình đen toàn màn hình (`100%` black) ngoài fade-in/fade-out đầu-cuối.
* **`AUTOMATED FAIL`**: Phát hiện cảnh đen toàn màn hình hoặc lỗi mất hình ảnh bất thường giữa video.

### Nhóm 7 — Nhất quán nhân vật (`Character Consistency QC`)
* **Không tuyên bố `0%` biến dạng chỉ dựa vào `animationMode`**.
* **Đo lường**:
  * Kiểm tra `official-character-reference.jpg`, `assetProvenance` và `rigConfig` (xác minh không thay đổi geometry gốc Concept A: đầu tròn, tỷ lệ, nét đơn, tay bao tay, chân bán nguyệt).
  * Kiểm tra sai lệch bất thường khi render (ví dụ clip lỗi/crop mất đầu).
* **`AUTOMATED PASS`**: Đủ provenance + rig config khớp Concept A; không lỗi render.
* **`MANUAL REVIEW`**: Kiểm tra trực quan các cảnh dùng `AI_I2V` hoặc cảnh có tương tác nhiều nhân vật.

### Nhóm 8 — Vùng an toàn Facebook Reels (`Safe Area QC`)
* **Định nghĩa hệ tọa độ**: Gốc tọa độ **`top-left (0, 0)`** trên canvas `1080 × 1920`.
* **Đo lường**: Kiểm tra **bounding box** của Tiêu đề và Phụ đề so với vùng an toàn đọc từ `layoutConfig` (thay đổi được qua config, không sửa code):
  * `titleSafeBox` (ví dụ `y: 330..630`)
  * `subtitleSafeBox` (ví dụ `y: 1275..1420`, bảo đảm chừa lề đáy `>= 27%` cho UI Facebook Reels).
* **`AUTOMATED FAIL`**: Bounding box của tiêu đề hoặc phụ đề tràn ra ngoài vùng an toàn cấu hình.

### Nhóm 9 — Watermark & Bản quyền (`Watermark QC`)
* **Đo lường**: Kiểm tra `assetProvenance` và nguồn asset (nhạc, ảnh, clip) không thuộc provider miễn phí có gắn watermark.
* **`AUTOMATED PASS`**: Toàn bộ asset có nguồn sạch, không watermark.
* **`AUTOMATED FAIL`**: Phát hiện nguồn asset có watermark hoặc thiếu provenance.
* **`MANUAL REVIEW`**: Bổ sung kiểm tra trực quan ở bước Preview khi không thể quét watermark tự động trên pixel.

### Nhóm 10 — Toàn vẹn Video & Audio (`Video Integrity`)
* **Đo lường**: Decode **toàn bộ** luồng video và **toàn bộ** luồng audio của `temp-reel.mp4` (`ffmpeg -v error -i temp-reel.mp4 -f null -`), kiểm tra không thiếu stream, đúng codec (`h264`, `aac`) và `pix_fmt` (`yuv420p`).
* **`AUTOMATED PASS`**: Decode 100% frames & audio samples với exit code `0`, không error log.
* **`AUTOMATED FAIL`**: Thiếu stream, lỗi decode giữa chừng, hoặc file hỏng.

---

## 3. Cấu trúc Đầu ra bắt buộc của QC Report
Mỗi lần chạy QC phải xuất bản ghi `QcReport` gồm đầy đủ các trường:
* `jobId`: ID của `ReelJob`
* `videoId`: ID phiên bản video (`temp-reel.mp4` / `final-reel.mp4`)
* `scriptVersion`: Phiên bản kịch bản đã duyệt dùng để tạo video
* `checkedAt`: Thời điểm kiểm tra (ISO-8601)
* `qcVersion`: Phiên bản bộ quy tắc QC (ví dụ `qc-v1.0`)
* `groupResults`: Mảng kết quả 10 nhóm (mỗi nhóm gồm `status`: `AUTOMATED_PASS` | `AUTOMATED_FAIL` | `WARNING` | `MANUAL_REVIEW`, kèm `evidence` hoặc `errorMessage`)
* `finalDecision` (chỉ nhận 1 trong 3 giá trị):
  * `APPROVED`: Tất cả điều kiện bắt buộc đạt `AUTOMATED_PASS` và **không còn** `MANUAL_REVIEW` hay `WARNING` chưa xử lý.
  * `REJECTED`: Có ít nhất 1 nhóm `AUTOMATED_FAIL`.
  * `PENDING_REVIEW`: Không có `AUTOMATED_FAIL`, nhưng còn `WARNING` hoặc `MANUAL_REVIEW` chờ người dùng duyệt.

---

## 4. Tích hợp VGN Quality Standard 2.0
* Kết hợp với **100-Point Rubric** tại [vgn-quality-standard-v2.md](../quality/vgn-quality-standard-v2.md) và **11 Critical Hard-Fail Rules** (`REJECTED` ngay bất kể tổng điểm).
* Ngưỡng tổng điểm: `95–100` (`EXCELLENT`), `90–94` (`GOOD`), `80–89` (`NEEDS_IMPROVEMENT`), `< 80` (`REJECTED`), và mọi Category phải đạt tối thiểu `Minimum`.
