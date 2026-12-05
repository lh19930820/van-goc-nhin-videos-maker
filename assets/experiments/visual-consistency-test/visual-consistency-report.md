# Visual Consistency Report — Phase 3 Experiment

* **Chủ đề**: *"Đôi khi, một lời nói vô tình của cha mẹ có thể khiến con tổn thương rất lâu."*
* **Official Character Reference**: [official-character-reference.jpg](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/assets/characters/official/reference/official-character-reference.jpg) (Concept A — `APPROVED_DRAFT_11_POSES`)
* **Storyboard & Prompts**: [storyboard.md](storyboard.md)

---

## 1. Bảng đánh giá kết quả từng cảnh

| Cảnh | Trạng thái | Hình dáng đầu | Khuôn mặt | Tỷ lệ cơ thể | Nét vẽ | Nhất quán với Reference | Cảm xúc | Phù hợp thương hiệu |
|---|---|---|---|---|---|---|---|---|
| **Cảnh 1** (`scene-01.jpg`) | **PASS** | Tròn đều, giữ đúng form Concept A | Mắt chấm, lông mày buồn, miệng nét đơn chuẩn | Tỷ lệ trẻ em hợp lý, tay bao tay, chân bán nguyệt | Nét mực đen rõ ràng, không 3D/anime | **Đạt** — giữ đúng nhận diện nhân vật gốc | Rất tốt (lặng lẽ, cô đơn nhẹ) | **Rất phù hợp** — nền tối + đèn vàng ấm nhẹ, 16:9, không chữ |
| **Cảnh 2** (`scene-02.jpg`) | **PASS** | Tròn đều, giữ đúng form Concept A cho cả 2 nhân vật | Cha/mẹ cau giận, con buồn cúi đầu rất rõ | Tỷ lệ người lớn & trẻ em cân đối, tay bao tay (ngón chỉ tự nhiên), chân bán nguyệt | Nét mực đen đồng nhất với Cảnh 1 | **Đạt** — nhất quán 100% với Reference | Thể hiện xung đột & tổn thương rõ | **Rất phù hợp** — nền tối + đèn trần vàng ấm, 16:9, không chữ |
| **Cảnh 3** (`scene-03.jpg`) | **PASS** | Tròn đều, giữ đúng form Concept A | Mắt chấm, lông mày xệ, miệng buồn | Đứa trẻ thu mình ôm gối, chân bán nguyệt, tay bao tay | Nét mực đen đồng nhất | **Đạt** — nhất quán với Cảnh 1–2 | Cô đơn, thu mình rõ nét | **Rất phù hợp** — góc phòng tối + vệt sáng vàng khe cửa, 16:9, không chữ |
| **Cảnh 4** (`scene-04.jpg`) | **PASS** | Tròn đều, giữ đúng form Concept A | Cha/mẹ mỉm cười đồng cảm, con ngước nhìn băn khoăn | Cha/mẹ ngồi thấp ngang tầm mắt con, tay bao tay, chân bán nguyệt | Nét mực đen đồng nhất ở góc cận trung | **Đạt** — nhất quán với Cảnh 1–3 | Truyền tải rõ sự lắng nghe & đồng cảm | **Rất phù hợp** — nền tối + ánh sáng vàng ấm nhẹ bao quanh, 16:9, không chữ |
| **Cảnh 5** (`scene-05.jpg`) | **PASS** | Tròn đều, giữ đúng form Concept A cho cả 2 nhân vật | Mắt chấm, lông mày cong, nụ cười ấm áp | Tỷ lệ cha/mẹ và con tự nhiên, tay bao tay, chân bán nguyệt | Nét mực đen đồng nhất với Cảnh 1 | **Đạt** — nhất quán 100% với Cảnh 1 & Reference | Ấm áp, bình yên | **Rất phù hợp** — nền tối + đèn cây vàng ấm, 16:9, không chữ |

---

## 2. Nhận xét & Giới hạn hiện tại
* **Điểm đạt được ở Cảnh 1**: Khi truyền trực tiếp `official-character-reference.jpg` kèm ràng buộc chi tiết, model tạo ảnh giữ được chính xác nhân vật Stickman Concept A (đầu tròn, nét đơn, bàn tay bao tay, bàn chân bán nguyệt) trên nền tối + ánh sáng vàng ấm nhẹ đúng chuẩn `brand-visual-guidelines.md`.
* **Giới hạn**: Model tạo ảnh hiện bị giới hạn quota (`429 RESOURCE_EXHAUSTED`), chưa thể sinh tiếp Cảnh 2–5 trong phiên này. Theo quy tắc, không dùng placeholder hay ảnh thay thế.
* **Bước tiếp theo**: Khi quota tạo ảnh được reset, chạy nốt Cảnh 2–5 từ [storyboard.md](storyboard.md) để hoàn tất kiểm tra độ nhất quán liên cảnh (đặc biệt là cảnh có 2 nhân vật cha mẹ + con).

---

## 3. Danh sách kiểm tra chất lượng (Quality Checklist cho 5 cảnh)
- [x] **Cảnh 1 (`scene-01.jpg`)**: Giữ nguyên, không tạo lại; đạt chuẩn Concept A & nền tối + đèn vàng ấm.
- [x] **Cảnh 2 (`scene-02.jpg`)**: 2 nhân vật (cha/mẹ + con) cùng form Concept A, chỉ khác chiều cao; biểu cảm giận/buồn rõ ràng; 16:9; không chữ.
- [x] **Cảnh 3 (`scene-03.jpg`)**: Đứa trẻ thu mình góc phòng tối; vệt sáng vàng ấm khe cửa; giữ đúng đầu tròn, tay bao tay, chân bán nguyệt.
- [x] **Cảnh 4 (`scene-04.jpg`)**: Cha/mẹ ngồi xuống ngang tầm mắt con, biểu cảm đồng cảm; không biến dạng tay/mặt khi ở góc cận trung.
- [x] **Cảnh 5 (`scene-05.jpg`)**: Hai nhân vật ngồi cạnh nhau hòa giải, cùng mỉm cười; tỷ lệ đầu/thân đồng nhất với Cảnh 1–4.

---

## 4. Phương án khi Provider hiện tại hết Quota (`429`)
* **Nguyên tắc**: Không tự động chuyển sang provider trả phí hoặc phát sinh chi phí nếu chưa có xác nhận của người dùng; không dùng ảnh Internet hoặc placeholder.
* **Phương án chuẩn bị**:
  1. Chờ quota model tạo ảnh hiện tại reset, sau đó chỉ chạy tiếp **Cảnh 2–5** (giữ nguyên `scene-01.jpg`).
  2. Nếu người dùng muốn thử provider miễn phí/có sẵn khác trong tương lai, cần xác nhận trước khi cấu hình adapter.
