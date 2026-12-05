# 03. Content Engine — Kịch bản tiếng Việt Vạn Góc Nhìn

> **Skill tham chiếu**: [vietnamese-reels-script/SKILL.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/.agents/skills/vietnamese-reels-script/SKILL.md)

---

## 1. Nhiệm vụ của Content Engine
Chuyển một chủ đề/ý tưởng (cùng nguồn tham khảo tùy chọn) thành **kịch bản Reel tiếng Việt nguyên bản** phù hợp văn phong nói tự nhiên và giá trị biên tập đa góc nhìn của Vạn Góc Nhìn.

---

## 2. Quy tắc biên tập & Ràng buộc ngôn ngữ
* **Nguyên bản (Originality)**: Sáng tạo góc nhìn và diễn đạt mới; không sao chép hay paraphrase sát nguyên văn video mẫu hoặc bài viết của người khác.
* **Văn nói tự nhiên**: Dùng câu ngắn, dễ nghe, nhịp ngắt rõ ràng; tránh văn nghị luận cứng nhắc, tránh từ Hán-Việt sáo rỗng, tránh lối dịch máy.
* **Tư duy đa góc nhìn**: Mỗi kịch bản tập trung **một ý lớn rõ ràng**, có tình huống/ví dụ gần gũi và gợi mở suy ngẫm thực tế; không rao giảng, mạt sát, kỳ thị hay giật gân câu view.
* **Chính xác & An toàn thông tin**: Không bịa đặt trích dẫn, không quy chụp phát ngôn cho nhân vật có thật khi không có nguồn; ghi nhận `fact_check_notes` nếu kịch bản chứa dữ kiện.
* **Thời lượng linh hoạt**: Khoảng `20–34 giây` (mục tiêu tham khảo `~24 giây`, điều chỉnh tự nhiên theo nội dung và tốc độ đọc thực tế; **tuyệt đối không cắt ngang lời thoại** để ép khung thời gian cứng).

---

## 3. Luồng xử lý & Kiểm tra tự động
1. **Phân tích đề tài**: Xác định góc nhìn (`angle`) và đối tượng người xem.
2. **Soạn thảo theo công thức 5 nhịp (~24 giây, 1 thông điệp rõ ràng, không nhồi nhét ý)**:
   * **0–3 giây**: Câu mở đầu gây tò mò (Hook chạm trúng vấn đề, không phóng đại/lừa dối).
   * **3–8 giây**: Tình huống thực tế (một lát cắt đời thường dễ đồng cảm).
   * **8–15 giây**: Diễn biến câu chuyện (mạch phát triển ngắn gọn, có cảm xúc).
   * **15–21 giây**: Bài học hoặc góc nhìn (điểm chạm sâu sắc, đa góc nhìn).
   * **21–24 giây**: Câu kết đáng suy ngẫm (đọng lại tự nhiên, không ép kiểu *"Comment bên dưới nếu..."*).
3. **Hậu kiểm biên tập & chính tả**:
   * Rà soát lỗi chính tả/dấu thanh tiếng Việt (tránh lỗi đồng âm như `"trí tiến thủ"` thay vì `"chí tiến thủ"` đã gặp ở video mẫu).
   * Tính thời lượng đọc ước tính dựa trên tốc độ thực của `VoiceProfile` đang chọn (khi đã có).
4. **Phiên bản hóa & Duyệt**: Lưu bản nháp có số phiên bản (`scriptVersion`); cho phép người dùng chỉnh sửa hoặc duyệt trước khi chuyển sang Storyboard Engine khi có yêu cầu hoặc góc nhìn còn mở.

---

## 4. Hợp đồng dữ liệu đầu ra (Validated Schema)
Đầu ra của `LlmProvider` phải được validate chặt tại biên hệ thống theo đúng schema của `vietnamese-reels-script`:
* `title` (ngắn gọn, 2 dòng đẹp trên bố cục tiêu đề)
* `topic`
* `angle`
* `hook`
* `narration_vi` (toàn văn lời đọc đã rà soát)
* `estimated_duration_seconds`
* `scenes` (chỉ gồm ý định cảnh ngắn gọn để chuyển cho Storyboard Engine)
* `subtitle_text` (văn bản chuẩn dấu để đối chiếu căn chỉnh phụ đề)
* `closing_line`
* `editorial_notes`
* `fact_check_notes` (khi có dữ kiện thực tế)
