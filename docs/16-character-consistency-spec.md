# 16. Character Consistency Specification — Quy chuẩn giữ nhất quán nhân vật

> **Tham chiếu gốc**: [official-character-reference.jpg](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/assets/characters/official/reference/official-character-reference.jpg)

---

## 1. Quy tắc bất biến khi sinh ảnh cảnh (Storyboard & Image Engine)
1. **Luôn truyền ảnh tham chiếu gốc**: Mọi lần gọi `ImageGenerationProvider` phải đính kèm `official-character-reference.jpg` (hoặc ảnh pose/expression tương ứng trong `assets/characters/official/`).
2. **Không viết prompt chung chung**: Cấm viết kiểu `"a stickman thinking"`. Mọi prompt cảnh phải mô tả đầy đủ:
   * Hành động & tư thế cụ thể của nhân vật Concept A
   * Biểu cảm khuôn mặt (mắt chấm, lông mày, miệng)
   * Bối cảnh nền tối + điểm nhấn ánh sáng vàng ấm nhẹ (không màu sặc sỡ)
   * Góc máy (cận/trung/toàn) & bố cục `16:9`
   * Ràng buộc bất biến: *"2D pure black-and-white minimalist round-head stickman, single black ink line body, mitten hands, flat semi-circle feet, identical to the reference image; no extra colors on character, no 3D, no gradients, no anime, no text/watermarks."*
3. **Kỹ thuật dự phòng khi model ảnh lệch nhân vật**:
   * **Image Editing / Inpainting**: Sinh nền tối + ánh sáng ấm trước, sau đó chèn/chỉnh sửa nhân vật từ `poses/` & `expressions/` chuẩn.
   * **Compositing**: Tách nền trong suốt cho các pose chuẩn của Concept A và ghép trực tiếp lên nền bối cảnh trong FFmpeg/Canvas nếu model AI làm biến dạng nét vẽ.
