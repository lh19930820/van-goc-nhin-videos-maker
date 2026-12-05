# 01. Product Requirements Document (PRD) — Vạn Góc Nhìn AI Reels Factory

> **Nguồn chuẩn quy tắc**: [van-goc-nhin-product-rules.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/.agents/rules/van-goc-nhin-product-rules.md)
> **Tài liệu tham chiếu phong cách**: [13-reference-video-analysis.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/docs/13-reference-video-analysis.md)

---

## 1. Tầm nhìn & Bản sắc sản phẩm
* **Tên hệ thống**: Vạn Góc Nhìn AI Reels Factory.
* **Thương hiệu & Slogan**: **Vạn Góc Nhìn** — *"Một thế giới, muôn cách nhìn."*
* **Định vị cốt lõi**: Đây là hệ thống sản xuất **video Facebook Reels tiếng Việt hoàn chỉnh** mang bản sắc Vạn Góc Nhìn, **không phải** công cụ sinh ảnh/video chung chung.
* **Giá trị biên tập**: Sâu sắc, đồng cảm, đa góc nhìn, thực tế, không phán xét; tránh áp đặt phán xét đạo đức một chiều, tránh giật gân câu tương tác.
* **Chủ đề trọng tâm**: Gia đình, nuôi dạy con, công sở, các mối quan hệ, tiền bạc/tư duy, bài học cuộc sống thực tế.

---

## 2. Đầu vào & Đầu ra bắt buộc

### 2.1. Thiết lập ban đầu (Versioned Configuration, không hardcode)
1. **Video mẫu tham chiếu** (`videos/video-example.mp4`) và báo cáo phân tích đã duyệt ([13-reference-video-analysis.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/docs/13-reference-video-analysis.md)).
2. **Style Profile có phiên bản** (chỉ tạo sau khi người dùng duyệt bản phân tích video mẫu).
3. **Hồ sơ nhân vật chính thức** (chờ người dùng chốt: trắng tối giản theo mẫu hay có điểm nhấn trang phục riêng).
4. **Cấu hình thương hiệu Vạn Góc Nhìn** (tên thương hiệu, watermark nếu bật, font/màu sắc, safe margins).
5. **Hồ sơ giọng đọc tiếng Việt đã audition & phê duyệt** (nữ, ưu tiên giọng miền Nam, kèm thông tin bản quyền/quota provider).
6. **Chính sách & kho nhạc nền có quyền sử dụng thương mại** (kèm metadata nguồn & giấy phép).

### 2.2. Đầu vào cho mỗi lần sản xuất video
* **Bắt buộc**: Chủ đề hoặc ý tưởng video (ví dụ: *"Vì sao cha mẹ không nên so sánh con mình với người khác?"*).
* **Tùy chọn**: Tài liệu tham khảo hoặc kịch bản/góc nhìn riêng do người dùng cung cấp.

### 2.3. Đầu ra bắt buộc cho mỗi Reel hoàn chỉnh
* **Định dạng kỹ thuật**: MP4, tỷ lệ `9:16`, độ phân giải `1080 × 1920`, `30 fps`, video `H.264`, audio `AAC` (khác với bản tải mẫu `720 × 1280` — phải render chuẩn `1080 × 1920`).
* **Thời lượng mục tiêu**: Khoảng `24 giây` (linh hoạt theo nhịp nói thực tế; ví dụ video mẫu là `~28.3 giây`). Tuyệt đối **không** cắt xén lời thoại hoặc làm lệch phụ đề chỉ để ép đúng 24 giây.
* **Nội dung hoàn chỉnh gồm**:
  1. Kịch bản tiếng Việt nguyên bản, văn nói tự nhiên, đúng chính tả.
  2. Giọng đọc tiếng Việt rõ ràng, truyền cảm (**mặc định nữ, ưu tiên miền Nam** — chỉ gắn nhãn miền Nam sau khi người dùng đã nghe thử và duyệt).
  3. Phụ đề tiếng Việt đầy đủ dấu, chia cụm ngắn dễ đọc, đồng bộ thời gian từ audio thực tế, nằm trong vùng an toàn Facebook Reels UI.
  4. Hình ảnh hoạt hình nhất quán nhân vật qua các cảnh, mang phong cách nghệ thuật tương đồng video mẫu (không sao chép nguyên bản khung hình, lời thoại, nhạc hay watermark `"Ngẫm"`).
  5. Tiêu đề thu hút hiển thị đúng bố cục đã duyệt (không nhúng chữ vào ảnh AI thô; render ở bước dựng video).
  6. Nhạc nền phù hợp có quyền thương mại, phối trộn dưới giọng đọc rõ ràng (không clipping).
  7. Báo cáo kiểm tra chất lượng (**QC Report**) và trạng thái duyệt của con người (**Human Approval**).

---

## 3. Quy trình sản xuất & Các cổng kiểm soát (Human-in-the-Loop)

Hệ thống vận hành theo 10 bước có kiểm soát, không tự động bỏ qua bước duyệt:

1. **Cổng 0 (Setup — chạy 1 lần / khi cập nhật)**: Phân tích video mẫu -> Duyệt Style Profile & Nhân vật -> Audition & Duyệt giọng đọc nữ miền Nam -> Xác nhận kho nhạc bản quyền.
2. **Nhận đề tài**: Người dùng nhập chủ đề (và nguồn/ràng buộc tùy chọn).
3. **Content Engine**: Tạo kịch bản tiếng Việt nguyên bản (`vietnamese-reels-script`), kiểm tra chính tả, văn phong nói và tính phù hợp Vạn Góc Nhìn. *(Cổng duyệt kịch bản nếu người dùng yêu cầu hoặc hướng đi chưa rõ).*
4. **Storyboard Engine**: Chia kịch bản thành các cảnh hợp lý (`consistent-cartoon-storyboard`), gán intent, thời lượng dự kiến, mô tả nhân vật bất biến và prompt tạo ảnh.
5. **Image Engine**: Sinh hình ảnh (và chuyển động cảnh nếu dùng I2V) qua provider adapter; lưu provenance & kiểm tra tính nhất quán nhân vật.
6. **Voice & Subtitle Engine**: Tạo file âm thanh giọng đọc từ kịch bản đã chốt (`vietnamese-voiceover-subtitles`); trích xuất/căn chỉnh timestamp thực tế theo từ/cụm; kiểm tra chính tả phụ đề.
7. **Video Rendering & QC Engine**: Dựng video hoàn chỉnh (ảnh/clip, motion, chuyển cảnh, tiêu đề, phụ đề, nhạc nền) vào đường dẫn tạm (`reels-rendering-quality-control`); chạy bộ QC kỹ thuật & nội dung; chỉ promote thành phẩm khi QC đạt.
8. **Xem trước & Phê duyệt**: Hiển thị video hoàn chỉnh + QC Report cho người dùng xem trước, duyệt hoặc yêu cầu tạo lại từng phần (reuse các bước upstream hợp lệ).
9. **Xuất bản (Tách biệt hoàn toàn)**: Chỉ đăng Facebook khi người dùng bật tường minh và đã xác minh tích hợp Meta chính thức (quyền, Page access, cấu hình).

---

## 4. Ràng buộc phi chức năng & Tính trung thực hệ thống
* **Không hardcode, không giả lập thành công**: Mọi secret qua biến môi trường; cấu hình có schema validation; không giả vờ provider đã kết nối, file đã tạo hay bài đã đăng.
* **Thử nghiệm thực tế trước khi chốt công nghệ**: Không mặc định bất kỳ thư viện TTS tiếng Việt miền Nam, Speech Alignment hay Image Generation nào đáp ứng yêu cầu khi chưa có kết quả kiểm chứng thực tế.
* **Tính năng chưa triển khai**: Phải hiển thị trạng thái rõ ràng trên UI/API (ví dụ `NOT_CONFIGURED` / `UNVERIFIED`), không dùng dữ liệu mẫu làm hành vi production.
