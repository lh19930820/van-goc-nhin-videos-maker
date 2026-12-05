# 04. Storyboard Engine — Phân cảnh & Tính nhất quán nhân vật

> **Skill tham chiếu**: [consistent-cartoon-storyboard/SKILL.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/.agents/skills/consistent-cartoon-storyboard/SKILL.md)

---

## 1. Nhiệm vụ của Storyboard Engine
Chuyển đổi kịch bản đã duyệt (`narration_vi` + `scenes` intent), **Style Profile** và **Character Profile** thành danh sách cảnh có cấu trúc, đảm bảo mỗi đoạn lời thoại có hình ảnh minh họa tương ứng và nhân vật đồng nhất xuyên suốt.

---

## 2. Xử lý mâu thuẫn thiết kế nhân vật hiện tại
* Trong skill `consistent-cartoon-storyboard`, từng có ghi chú concept tạm: *"đầu tròn trắng, nét mặt tối giản, áo hoodie xanh"*.
* Kết quả kiểm tra trực tiếp `videos/video-example.mp4` cho thấy video mẫu dùng **nhân vật trắng toàn thân nét phác thảo tối giản, không mặc áo hoodie xanh**.
* **Quy tắc áp dụng**: Storyboard Engine **không được hardcode mô tả áo hoodie xanh hay bất kỳ tạo hình nào** trong code. Mọi mô tả nhân vật bất biến (`invariant character descriptors`) phải đọc từ `CharacterProfile` đã được người dùng phê duyệt sau bước `13-reference-video-analysis.md`.

---

## 3. Quy trình tạo Storyboard
1. **Chia nhịp thị giác (`Visual Beats`)**:
   * Chia `narration_vi` thành từng đoạn ý hình ảnh rõ ràng (thông thường 5–6 cảnh như video mẫu, linh hoạt theo nhịp nội dung; không ép số lượng cứng).
   * Gán khoảng thời gian dự kiến (`in/out`) cho từng cảnh; thời gian chính thức sẽ được cập nhật lại sau khi có audio thực tế ở Voice Engine.
2. **Đặc tả đầy đủ cho từng cảnh**:
   * `sceneId`, `order`, `purpose` và đoạn `narrationSegment` tương ứng.
   * Trạng thái nhân vật: hành động, cảm xúc, tư thế, vị trí trong khung hình.
   * Bối cảnh & đạo cụ liên quan trực tiếp tới câu thoại (không thêm cảnh trang trí vô nghĩa).
   * Bố cục khung hình (`16:9` nếu giữ bố cục letterbox như video mẫu, hoặc theo `StyleProfile` được duyệt), góc máy, thứ tự thị giác.
   * Ánh sáng & bảng màu dựa trên Style Profile (ví dụ nền đơn sắc chì/than trầm + điểm nhấn ánh sáng vàng-trắng ấm).
   * Ý tưởng chuyển động (`motionInstruction`: hành động nhân vật hoặc pan/zoom/cut) và chuyển cảnh.
   * `imagePrompt` (nhắc lại đầy đủ mô tả bất biến của nhân vật hoặc gắn tham chiếu ảnh nhân vật) và `negativePrompt`.
3. **Quy tắc cấm chữ trong ảnh AI**:
   * Không yêu cầu model ảnh vẽ tiêu đề hay phụ đề tiếng Việt vào ảnh tạo ra, trừ khi model được kiểm chứng chắc chắn viết đúng dấu tiếng Việt. Mặc định toàn bộ tiêu đề & phụ đề được render ở bước dựng video.
4. **Tính nguyên bản bố cục**:
   * Không sao chép y nguyên bố cục khung hình hay tình huống cụ thể của video mẫu; chỉ kế thừa ngôn ngữ nét vẽ, ánh sáng, nhịp độ và tạo hình nhân vật đã duyệt.

---

## 4. Đầu ra bắt buộc & Acceptance Checks
* **Đầu ra**: Danh sách cảnh có cấu trúc gồm `sceneId`, mapping lời thoại, thời lượng dự kiến, mô tả hình ảnh, trạng thái nhân vật, `imagePrompt`, `negativePrompt`, `motionInstruction`, và `continuityNotes`.
* **Kiểm tra chấp nhận**:
  * Đầy đủ mở đầu – phát triển – kết thúc.
  * Mọi cảnh đều phục vụ trực tiếp lời đọc.
  * Chuỗi mô tả nhân vật (tỷ lệ đầu/thân, nét viền, trang phục, sắc độ) nhất quán 100% giữa mọi cảnh.
