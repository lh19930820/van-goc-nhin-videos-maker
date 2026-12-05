# Animation Approach Research — Phase 5 Revision

> Đánh giá 3 phương án tạo chuyển động nhân vật thực sự cho **Stickman Concept A** (không dùng slideshow pan/zoom ảnh tĩnh).

---

## 1. So sánh 3 phương án

| Tiêu chí | A. AI Image-to-Video (I2V) | B. 2D Rig Animation (Khung xương 2D) | C. 2D Frame-by-frame Animation |
|---|---|---|---|
| **Công cụ / Công nghệ** | Runway Gen-3/4, Kling, Luma, Hailuo, Veo (Cloud API) | SVG/Canvas/Lottie/Rive/Remotion + FFmpeg (tách đầu, thân, tay, chân, mắt, miệng thành layer điều khiển bằng keyframe) | Vẽ tay từng frame hoặc AI sinh chuỗi frame liên tiếp (12–24 fps) |
| **Chi phí thực tế** | **Cao** (tính phí theo giây/credit; ~5–6 cảnh × 4s mỗi video tốn chi phí đáng kể khi sản xuất hàng loạt) | **Rất thấp / Miễn phí** (chạy 100% local bằng Node.js/Remotion/FFmpeg, không tốn phí API theo giây) | **Rất cao** (tốn nhiều lần gọi AI hoặc công sức vẽ tay) |
| **Thương mại** | Tùy gói trả phí của từng provider | **100% an toàn thương mại** (tự sở hữu toàn bộ code & rig) | Tùy nguồn sinh frame |
| **Giữ nhất quán nhân vật** | **Trung bình** — dễ bị biến dạng nét đơn, lệch tỷ lệ đầu/tay bao tay khi nhân vật quay người | **Tuyệt đối (100%)** — khóa cứng hình học Concept A (đầu tròn `1:2.5`, nét mực đơn, tay bao tay, chân bán nguyệt) | **Thấp–Trung bình** nếu dùng AI; **Cao** nếu vẽ tay nhưng không tự động hóa được |
| **Khả năng tự động hóa** | Cao (qua API) nhưng khó kiểm soát chính xác từng cử chỉ khớp lời thoại | **Rất cao** — chỉ cần map hành động (`bow_head`, `point`, `walk`, `explain`, `blink`) theo timestamp lời đọc | **Thấp** |
| **Ưu điểm** | Chuyển động tự nhiên, ánh sáng/môi trường sống động | Nhất quán 100%, miễn phí render, kiểm soát chính xác từng khung hình & biểu cảm theo lời thoại | Biểu cảm tự do, mượt mà |
| **Nhược điểm** | Tốn phí, rủi ro méo nhân vật, chưa có API miễn phí ổn định | Cần thiết kế bộ rig & thư viện hành động ban đầu cho Concept A | Chi phí/thời gian quá lớn cho Reels hằng ngày |

---

## 2. Kết luận & Hướng thử nghiệm
* **Phương án B (2D Rig Animation)** là lựa chọn **tối ưu nhất** cho Stickman Concept A vì:
  1. Nhân vật Concept A có cấu tạo hình học tối giản, cực kỳ phù hợp để rig từng bộ phận (đầu, mắt, lông mày, miệng, thân, 2 tay, 2 chân).
  2. Giữ **100% nhất quán** qua mọi cảnh, không bị AI làm biến dạng.
  3. Chạy local bằng FFmpeg/Canvas với **chi phí bằng 0**.
* **Thử nghiệm thực tế**: Tạo đoạn **2D Rig Animation dài 4 giây (120 frames, 30 fps)** cho **Cảnh 1** (đứa trẻ ngồi trên ghế trong phòng tối có đèn bàn vàng ấm: chớp mắt, cúi đầu buồn, khẽ đung đưa tay và thở nhẹ).
