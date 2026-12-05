# Animation Test Report — Phase 5 (Hybrid AI + 2D)

> **Trạng thái**: Chờ người dùng xem trước và phê duyệt (`PENDING_USER_APPROVAL`).

---

## 1. Công nghệ thực tế đã sử dụng
* **File video thử nghiệm**: [hybrid-animation-test.mp4](hybrid-animation-test.mp4) (`1080 × 1920`, `9:16`, `30 fps`, `H.264`, `4.0s`)
* **AI Image-to-Video (I2V)**: **Chưa chạy được trong môi trường hiện tại** vì không có API I2V miễn phí không cần thẻ/đăng nhập (Runway/Kling/Luma/Hailuo đều yêu cầu tài khoản & credit trả phí; tuân thủ quy tắc không tự ý đăng ký/phát sinh chi phí).
* **Bối cảnh & Phong cách**: Kế thừa thiết kế Cảnh 1 từ Phase 3 (`scene-01.jpg`: phòng tối xám-đen + đèn bàn vàng ấm).
* **2D Rig Animation (Node.js Canvas/RGBA -> FFmpeg)**: Điều khiển trực tiếp chuyển động nhân vật Stickman Concept A (cúi đầu, chớp mắt, cụp lông mày, miệng buồn, cử động hai tay trên đùi, thở nhẹ).
* **FFmpeg Composition**: Đóng gói lên canvas `1080 × 1920` nền đen, khung chính `16:9` ở giữa (`y = 656`), tiêu đề tiếng Việt phía trên.

---

## 2. Đánh giá kết quả
* **Lỗi biến dạng nhân vật**: **0%** (đầu tròn, nét mực đơn, tay bao tay, chân bán nguyệt giữ nguyên 100% chuẩn Concept A).
* **Chi phí thực tế**: **0đ**.
* **Thời gian tạo**: `< 2 giây` (render 120 frames + encode H.264).
* **Khả năng tự động hóa**: **Rất cao** — chạy hoàn toàn bằng Node.js + FFmpeg, dễ gắn vào pipeline Phase 6.
* **Bản quyền & Thương mại**: **100% an toàn thương mại** (không phụ thuộc điều khoản free-tier có watermark của I2V).
