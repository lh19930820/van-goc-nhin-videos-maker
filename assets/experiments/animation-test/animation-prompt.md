# Animation Prompt & Keyframe Spec — Scene 1 (`hybrid-animation-test.mp4`)

* **Cảnh chọn thử nghiệm**: Cảnh 1 (`scene-01.jpg` — Đứa trẻ ngồi im lặng trong phòng tối có đèn bàn vàng ấm).
* **Character Reference**: `assets/characters/official/reference/official-character-reference.jpg` (Concept A).

---

## 1. Prompt chuẩn cho AI Image-to-Video (khi tích hợp I2V ở Phase 6 nếu được duyệt)
> Subtle natural 2D animation of the exact black-and-white round-head stickman child sitting on the wooden stool in the dimly lit room. Over 4 seconds, the character blinks softly, slowly bows its head downward with a sad expression, and gently brings its white mitten hands closer together on its lap. Warm golden desk lamp light flickers very subtly. Keep head shape, single-line body, mitten hands, and semi-circle feet 100% consistent with the reference image. No camera zoom, no text, no watermark.

---

## 2. Đặc tả Keyframe 2D Rig (Đã thực thi trong `hybrid-animation-test.mp4`)
* `0.0s – 1.2s`: Ngồi thẳng trên ghế, thở nhẹ (`sin(t * 2.2) * 2.5px`), chớp mắt tại `0.55s – 0.72s`.
* `1.2s – 2.7s`: Cúi đầu từ từ (`ease` interpolation), lông mày cụp xuống, miệng chuyển sang nét cong buồn, hai tay bao tay khép nhẹ vào nhau trên đùi.
* `2.7s – 4.0s`: Giữ tư thế cúi đầu buồn, chớp mắt lần 2 tại `3.15s – 3.32s`.
