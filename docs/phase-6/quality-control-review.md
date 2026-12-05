# Quality Control Review — Nhật ký nâng cấp `quality-control-spec.md`

> **Tài liệu đã cập nhật**: [quality-control-spec.md](quality-control-spec.md)

---

## 1. Tóm tắt các điểm đã nâng cấp (Sửa False Positive / False Negative)
1. **Phân tách 4 trạng thái rõ ràng**: `AUTOMATED PASS`, `AUTOMATED FAIL`, `WARNING`, `MANUAL REVIEW` — không gán `PASS` cho những thứ máy chưa đo được.
2. **Audio QC (Nhóm 2 & 3)**: Tách kiểm tra riêng `voiceTrack`, `musicTrack`, và `mixedAudio`; bỏ cách kiểm tra sơ sài `videoDuration >= voiceDuration`, thay bằng đối chiếu `voiceStart/End` và câu cuối trong script với audio thực tế.
3. **Animation QC (Nhóm 5)**: Bỏ dùng `freezedetect` làm bằng chứng duy nhất (tránh slideshow pan/zoom qua mặt QC); yêu cầu đo chuyển động trong vùng nhân vật tách biệt với camera, hỗ trợ `intentionalHold`, và fallback `MANUAL REVIEW`.
4. **Black Frame QC (Nhóm 6)**: Chỉnh ngưỡng `blackdetect` để không báo lỗi nhầm (`false positive`) trên nền tối xám-đen đã duyệt.
5. **Character Consistency QC (Nhóm 7)**: Không kết luận `0%` biến dạng chỉ dựa vào `animationMode`; kiểm tra provenance + rig config Concept A và chuyển `MANUAL REVIEW` với cảnh `AI_I2V`.
6. **Safe Area QC (Nhóm 8)**: Định nghĩa gốc tọa độ `top-left (0,0)` và kiểm tra bằng bounding box đọc từ `layoutConfig`.
7. **Watermark QC (Nhóm 9)** & **Subtitle QC (Nhóm 4)** & **Video Integrity (Nhóm 10)**: Bổ sung đối chiếu SRT với `ScriptVersion` đã duyệt, decode 100% video/audio, và `MANUAL REVIEW` cho watermark nếu chưa có visual scan tự động.

---

## 2. Phân loại khả năng triển khai kỹ thuật

### Đã có giải pháp kỹ thuật cụ thể (FFmpeg / Parser / Config)
* **Nhóm 1 (Video Format)** & **Nhóm 10 (Video Integrity)**: `ffprobe` + `ffmpeg -v error -i ... -f null -`.
* **Nhóm 2 (Audio QC — mức volume/clipping/decode)**: `ffmpeg volumedetect`, `silencedetect`, `ebur128`.
* **Nhóm 4 (Subtitle QC)**: SRT parser + chuẩn hóa Unicode NFC đối chiếu `ScriptVersion.subtitle_text`.
* **Nhóm 6 (Black Frame QC)**: `ffmpeg blackdetect` với ngưỡng tinh chỉnh cho nền tối.
* **Nhóm 8 (Safe Area QC)**: Tính toán giao cắt bounding box theo `layoutConfig`.

### Vẫn cần thử nghiệm thực tế (PoC ở Phase 7)
* **Nhóm 3 (Đối chiếu câu cuối script với audio)**: Cần thử nghiệm Whisper/STT local hoặc forced alignment để xác minh câu cuối không bị cắt.
* **Nhóm 5 (Đo chuyển động vùng nhân vật tách khỏi camera)**: Cần PoC thuật toán diff pixel trong `characterBoundingBox` (hoặc metadata keyframe từ `2D_RIG`).
* **Nhóm 7 (Phát hiện biến dạng render)** & **Nhóm 9 (Visual Watermark Scan)**: Hiện dùng provenance + `MANUAL REVIEW`; nếu muốn tự động hóa hoàn toàn cần thử nghiệm thêm vision check.

---

## 3. Final Review — Phân loại Tính khả thi Thực tế
* **Đã có công cụ và đã chạy thử**: `ffprobe` (Nhóm 1 Format), `ffmpeg volumedetect` / `silencedetect` / `ebur128` (Nhóm 2 Audio), `ffmpeg blackdetect` (Nhóm 6 Black Frame), `ffmpeg -v error -f null -` (Nhóm 10 Video Integrity).
* **Đã có phương pháp nhưng chưa chạy thử**: Parser `SRT` đối chiếu `ScriptVersion` chuẩn NFC (Nhóm 4 Subtitle), kiểm tra giao cắt bounding box theo `layoutConfig` (Nhóm 8 Safe Area).
* **Cần PoC ở Phase 7**: Đối chiếu câu cuối script với audio bằng Local Whisper/STT (Nhóm 3 Voice Completeness), thuật toán tách chuyển động vùng nhân vật khỏi camera (Nhóm 5 Animation QC).
* **Cần người duyệt thủ công (`MANUAL_REVIEW`)**: Kiểm tra biến dạng trên cảnh `AI_I2V` (Nhóm 7) và quét trực quan watermark (Nhóm 9).
