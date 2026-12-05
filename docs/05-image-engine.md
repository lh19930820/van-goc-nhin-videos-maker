# 05. Image Engine — Tạo ảnh theo phong cách mẫu & Nhất quán nhân vật

> **Tham chiếu**: [van-goc-nhin-product-rules.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/.agents/rules/van-goc-nhin-product-rules.md) (Mục 3, 5, 6) & [13-reference-video-analysis.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/docs/13-reference-video-analysis.md)

---

## 1. Nhiệm vụ của Image Engine
Nhận storyboard có cấu trúc và tạo tài sản hình ảnh (và clip chuyển động nếu sử dụng I2V) cho từng cảnh thông qua `ImageGenerationProvider` adapter, bảo đảm đồng bộ phong cách với `StyleProfile` và giữ đúng tạo hình nhân vật qua tất cả các cảnh.

---

## 2. Giao diện Adapter & Yêu cầu kỹ thuật
* **Provider Interface (`ImageGenerationProvider`)**:
  * Đầu vào: `sceneId`, `imagePrompt`, `negativePrompt`, `aspectRatio` (ví dụ `16:9` khớp khung tranh mẫu `1080×608` hoặc `9:16` nếu style profile đổi), `styleReference` / `characterReferenceImages`, `seed`, `idempotencyKey`.
  * Đầu ra bắt buộc (validated): `assetId`, `storagePath`, `width`, `height`, `provider`, `modelVersion`, `promptUsed`, `seed`, `license/provenanceMetadata`.
* **Tùy chọn Motion (`ImageToVideoProvider` vs 2D Motion)**:
  * Quan sát từ `videos/video-example.mp4` cho thấy video mẫu có hoạt ảnh nhân vật trong từng đoạn 4 giây (bước đi, mở sách, giơ tay, hạt sáng bay).
  * Kiến trúc tách riêng bước `StaticImageGeneration` và bước `SceneMotionGeneration` (tùy chọn bật/tắt theo `StyleProfile` và chi phí):
    * **Mức MVP tối thiểu**: Ảnh tĩnh chất lượng cao + hiệu ứng zoom/pan có chủ đích và chuyển cảnh ở Video Rendering Engine.
    * **Mức nâng cao giống mẫu hơn**: Chuyển ảnh tĩnh từng cảnh thành clip 4s qua `ImageToVideoProvider` (cần thử nghiệm thực tế để đánh giá độ biến dạng nhân vật).

---

## 3. Cơ chế giữ nhất quán nhân vật & phong cách
1. **Character Reference Pack**: Lưu ảnh mẫu nhân vật chuẩn (`character sheet` đã được người dùng duyệt) trong cấu hình phiên bản hóa thay vì chỉ dựa vào văn bản.
2. **Style Lock**: Ghép khối mô tả phong cách từ `StyleProfile` (nét phác thảo chì/than 2D, đánh bóng crosshatch, nền tối trầm, ánh sáng vàng-trắng ấm, không bóng 3D, không chữ trong ảnh) một cách nhất quán vào mọi lệnh gọi provider.
3. **Kiểm tra đầu ra ảnh**:
   * Validate kích thước, tỷ lệ khung hình, file ảnh đọc được, không rỗng.
   * Ghi nhận lỗi tường minh nếu provider từ chối/lỗi mạng; thử lại theo chính sách retry có điều chỉnh prompt có kiểm soát.
   * **Cấm tuyệt đối**: Không âm thầm thay thế bằng ảnh stock không liên quan hoặc tạo dữ liệu giả khi sinh ảnh thất bại.

---

## 4. Rủi ro & Hạng mục cần PoC kiểm chứng thực tế
Trước khi chọn model/provider cho production, phải thử nghiệm thực tế với 1 kịch bản gồm 6 cảnh liên tiếp để đo:
1. Tỷ lệ giữ nguyên hình dáng đầu-thân, đường nét chì và trang phục nhân vật trên 6 cảnh (đặc biệt khi đổi góc máy gần/xa như Scene 5 và Scene 6).
2. Khả năng giữ tông đơn sắc trầm + điểm nhấn ánh sáng ấm mà không bị trôi sang phong cách hoạt hình 3D hoặc anime nhiều màu.
3. Nếu bật Image-to-Video: đo tỷ lệ lỗi méo tay/mặt, giật khung hình, chi phí và thời gian xử lý mỗi video ~24–28s.
4. Điều khoản sử dụng thương mại của provider ảnh/I2V và lưu trữ provenance đầy đủ cho từng `assetId`.
