# 13. Reference Video Analysis (`videos/video-example.mp4`)

> **Trạng thái**: Chờ người dùng phê duyệt (`PENDING_APPROVAL`).
> Theo `reference-video-analysis` skill, **chưa tạo** file cấu hình style profile máy đọc (JSON/config) và **chưa triển khai code** cho đến khi người dùng xác nhận và duyệt bản phân tích này.

---

## 1. Nguồn kiểm tra & Phân loại độ tin cậy

* **File phân tích**: `videos/video-example.mp4` (`2,713,716` bytes)
* **Phương pháp kiểm tra thực tế**:
  * Đọc metadata luồng video/audio bằng `ffprobe`.
  * Phát hiện chuyển cảnh, đo độ sáng/vùng hiển thị pixel, và đo âm lượng (`ebur128`, `volumedetect`) bằng `ffmpeg` + script đo tọa độ hàng pixel.
  * Xem trực tiếp các khung hình theo từng giây (`read_file` trên file MP4 và các ảnh trích xuất) và nghe/kiểm tra file âm thanh trích xuất (`example_audio.mp3`).
* **Quy ước phân loại trong tài liệu**:
  * **Observed**: Đo đạc hoặc quan sát trực tiếp từ file `videos/video-example.mp4`.
  * **Estimated**: Ước lượng gần đúng từ dữ liệu quan sát.
  * **Unknown**: Không thể xác định chắc chắn từ file đầu vào.
  * **Recommendation**: Đề xuất áp dụng cho hệ thống **Vạn Góc Nhìn AI Reels Factory**.

---

## 2. Technical Metadata (Observed)

| Thuộc tính | Giá trị đo được (`Observed`) | Ghi chú đối chiếu với mục tiêu Vạn Góc Nhìn |
|---|---|---|
| Container | QuickTime / MP4 (`isom`, `isomiso2avc1mp41`) | Khớp định dạng MP4 |
| Thời lượng tổng (format / audio) | `28.466 s` (`28.333 s` video, `850` frames) | Dài hơn mục tiêu tham khảo ~24s, chứng minh thời lượng cần linh hoạt theo lời thoại |
| Độ phân giải | `720 × 1280` (SAR `1:1`, DAR `9:16`) | Thấp hơn mục tiêu sản xuất `1080 × 1920` (tỷ lệ scale `1.5×`) |
| Frame rate | `30 fps` (`30/1`) | Khớp mục tiêu `30 fps` |
| Video codec | H.264 / AVC (`avc1`, High@L3.1, `yuv420p`, `bt709`, progressive) | Khớp mục tiêu H.264 |
| Video bitrate | `704,289 bps` (~704 kbps) | Có thể tăng bitrate khi xuất `1080 × 1920` |
| Audio codec | HE-AAC (`mp4a.40.5`), `44,100 Hz`, Stereo (`2 channels`) | Khớp mục tiêu AAC |
| Audio bitrate | `54,744 bps` (~55 kbps) | Đề xuất ≥ 128 kbps AAC cho bản xuất chính thức |
| Audio loudness (`ebur128`) | Integrated `-14.1 LUFS`, `LRA 1.3 LU` | Phù hợp mức phát trên mạng xã hội di động |
| Audio volume (`volumedetect`) | Mean `-16.8 dB`, Max `-1.8 dB` | Không bị vỡ tiếng (no clipping) |

---

## 3. Phân tích Bố cục khung hình (`720 × 1280`, Observed)

Video không vẽ minh họa tràn toàn màn hình 9:16 mà sử dụng **bố cục khung ngang 16:9 đặt giữa nền đen tuyệt đối (`#000000`)**:

| Vùng thành phần | Tọa độ Y (`720×1280`, Observed) | Tỷ lệ theo chiều cao | Quy đổi gợi ý cho `1080×1920` (`Recommendation`) |
|---|---|---|---|
| Lề đen trên (Top margin) | `y = 0 – 225` (`226 px`) | `~17.7%` | `y = 0 – 338` |
| Tiêu đề mở đầu (2 dòng, cố định) | `y = 226 – 416` (`~191 px`) | `~14.9%` | `y = 339 – 624` |
| Khe hở tiêu đề – khung tranh | `y = 417 – 436` (`20 px`) | `~1.6%` | `~30 px` |
| **Khung tranh minh họa (16:9)** | `y = 437 – 842` (`720 × 406 px`) | `~31.7%` | `1080 × 608 px` (`y ≈ 656 – 1263`) |
| Khe hở khung tranh – phụ đề | `y = 843 – 856` (`14 px`) | `~1.1%` | `~21 px` |
| Phụ đề (1–2 dòng) | `y = 857 – 928` (`~72 px`) | `~5.6%` | `y ≈ 1286 – 1392` |
| Lề đen dưới (Safe area cho UI Reels) | `y = 929 – 1279` (`351 px`) | `~27.4%` | `y ≈ 1393 – 1919` |

* **Nhận xét bố cục (`Observed` + `Recommendation`)**:
  * Khoảng lề dưới `27.4%` giúp phụ đề nằm hoàn toàn phía trên vùng nút tương tác & caption của Facebook Reels.
  * Trong khung tranh mẫu có chữ ký nhỏ `"Ngẫm"` màu trắng nghiêng ở góc trên bên phải khung tranh (`y ≈ 450`). Theo Rule 3 & 7, **tuyệt đối không sao chép `"Ngẫm"`**; thay bằng watermark/tên thương hiệu **Vạn Góc Nhìn** nếu người dùng muốn hiển thị nhận diện.

---

## 4. Bảng phân rã cảnh (Scene Breakdown Table)

Thời điểm chuyển cảnh được xác minh bằng `ffmpeg` scene filter (`gt(scene, 0.08)`) kết hợp đối chiếu khung hình và lời thoại:

| Cảnh | Thời gian (`Observed`) | Thời lượng (`Estimated`) | Bối cảnh & Nhân vật (`Observed`) | Chuyển động / Hiệu ứng (`Observed`) | Lời thoại tương ứng (`Observed`) |
|---|---|---|---|---|---|
| 1 | `0.0s – 8.1s` | `~8.1s` (2 nhịp ~4s) | Phòng đọc sách tối ấm; một người ngồi bàn học dưới ánh đèn/nến vàng viết bài; nhân vật chính đứng bên trái cầm sổ, suy nghĩ/băn khoăn rồi lấy sách đọc theo | Nhân vật quay đầu, giơ tay lên đầu bối rối, mở sách đọc; ánh nến lấp lánh nhẹ | *"Tiếp xúc nhiều với người biết kiếm tiền, bạn mới nhận ra người giàu còn nỗ lực vươn lên hơn cả bạn. Tiếp xúc nhiều với người có chí tiến thủ, bạn sẽ tự cảm thấy xấu hổ nếu lười nhác."* |
| 2 | `8.1s – 12.1s` | `4.0s` | Công viên có ghế đá và cây cối; nửa đầu u ám có sương/mây tối, nửa sau bừng sáng ánh nắng vàng ấm khi nhân vật bạn vỗ vai khích lệ | Sương mờ tan, tia sáng bừng lên phía sau, nhân vật chính dang hai tay mỉm cười | *"Tiếp xúc nhiều với người mang năng lượng tích cực, bạn sẽ không còn ngại ngùng..."* |
| 3 | `12.1s – 16.1s` | `4.0s` | Đường phố buổi tối có hàng rào và đèn đường phát sáng; 4 nhân vật trắng giống nhau khoác vai cùng bước đi về phía trước | Chuyển động bước đi nhịp nhàng hướng về camera | *"...mà bỏ đi sự tiêu cực và than oán."* |
| 4 | `16.1s – 20.1s` | `4.0s` | Đỉnh đồi/vách đá nhìn xuống dãy nhà nhỏ dưới bầu trời đêm đầy sao; 2 nhân vật đứng cạnh nhau, một người đặt tay lên vai người kia | Gió/nhịp thở nhẹ, ánh mắt trao đổi giữa hai nhân vật | *"Con người ở đời qua lại với ai, sẽ bị ảnh hưởng rồi trở thành người như thế đó."* |
| 5 | `20.1s – 24.1s` | `4.0s` | Bàn làm việc có màn hình máy tính phát sáng, bàn phím, chồng tài liệu, đèn bàn; nhân vật ngồi làm việc tập trung rồi gục ngủ kiệt sức | `~21.0s–22.8s`: Zoom cận vào hành động gõ phím/ghi chép đầy quyết tâm; `~23.0s–24.1s`: Cắt sang góc rộng nhân vật gục ngủ trên bàn | *"Cho nên đến gần những người ưu tú không phải là để dựa dẫm vào họ..."* |
| 6 | `24.1s – 28.33s` | `~4.2s` | Khung cảnh đêm rộng mở phản chiếu ánh sáng trên mặt đất/mặt nước, bầu trời sao; nhân vật khoác áo choàng trắng và đội vương miện nét vẽ tay | Giơ hai tay lên cao, hàng loạt đốm sáng vàng trắng bay tỏa ra xung quanh | *"...mà là để giúp bản thân mình cũng trở nên ưu tú giống như họ."* |

---

## 5. Phân tích Ngôn ngữ Hình ảnh & Nhân vật

### 5.1. Phong cách minh họa & Bảng màu (`Observed`)
* **Phong cách**: Tranh minh họa 2D nét chì / mực phác thảo (`hand-drawn charcoal & ink sketch`) trên nền đơn sắc xám-chì / xanh đen trầm (`monochrome slate/charcoal`).
* **Điểm nhấn màu sắc**: Chủ yếu dùng dải xám (`grayscale/desaturated slate`) kết hợp **ánh sáng điểm nhấn vàng-trắng ấm** (ngọn nến, ánh nắng bừng sáng, màn hình máy tính, các hạt sao lấp lánh). Không dùng màu sặc sỡ hay bóng 3D nhựa bóng bẩy.
* **Nét vẽ & Chất liệu**: Nét viền đen/xám đậm rõ ràng, đánh bóng kiểu gạch chéo (`cross-hatching` / `chalk texture`) ở nền, mặt đất, đồ vật.

### 5.2. Ràng buộc nhân vật tái sử dụng (`Reusable Character Constraints`)
> [!IMPORTANT]
> **Phát hiện quan trọng**: Video mẫu thực tế **KHÔNG** dùng áo hoodie xanh như giả định tạm trước đó trong `consistent-cartoon-storyboard/SKILL.md`.
* **Hình dáng (`Observed`)**: Nhân vật người tối giản toàn thân màu trắng (`minimalist white humanoid figure`), đầu tròn lớn tỷ lệ hoạt hình (~1:3 đến 1:3.5 so với chiều cao cơ thể), thân-tay-chân màu trắng liền khối với viền mực tối và đánh bóng chì nhẹ ở mép.
* **Trang phục mặc định (`Observed`)**: Không mặc quần áo tách màu ở các cảnh thường (ngoại trừ Scene 6 dùng áo choàng trắng + vương miện nét phác thảo mang tính ẩn dụ).
* **Khuôn mặt (`Observed`)**: Tối giản — mắt chấm đen hoặc nét cong khi cười/nhắm, lông mày đơn giản biểu đạt suy tư/quyết tâm, miệng nét mảnh.
* **Nhân vật phụ (`Observed`)**: Dùng cùng hệ thiết kế nhân vật trắng tối giản để giữ thống nhất thế giới thị giác (chỉ phân biệt qua tư thế, vị trí, đạo cụ).

### 5.3. Quy tắc Tiêu đề & Phụ đề (`Observed` + `Recommendation`)
* **Tiêu đề (`Title`)**:
  * `Observed`: Căn giữa trong vùng đen phía trên khung tranh, 2 dòng (`Ở Gần Ai, / Giống Người Đó`), font sans-serif nét tròn đậm màu trắng, viết hoa chữ cái đầu mỗi từ (`Title Case`), hiển thị xuyên suốt từ đầu đến cuối video.
  * `Recommendation`: Render tiêu đề ở bước dựng video (không nhúng trong ảnh AI), sử dụng font hỗ trợ đầy đủ dấu tiếng Việt (ví dụ nhóm Geometric/Rounded Sans như Quicksand/Nunito/Montserrat/Inter — cần thử nghiệm font thực tế).
* **Phụ đề (`Subtitles`)**:
  * `Observed`: Căn giữa trong vùng đen ngay dưới khung tranh, font sans-serif thường màu trắng, 1–2 dòng ngắn (khoảng 4–8 từ mỗi dòng), không có dấu chấm cuối câu, chữ thường theo ngữ cảnh câu.
  * `Observed (Lỗi ở video mẫu)`: Phụ đề ở giây `00:05` ghi sai chính tả `"người có trí tiến thủ"` (đúng phải là `"chí tiến thủ"`). Hệ thống Vạn Góc Nhìn cần kiểm tra chính tả tiếng Việt bắt buộc trước khi render.

### 5.4. Chuyển động & Nhịp dựng (`Observed` + `Estimated`)
* **Nhịp dựng**: Mỗi ý ngắn ứng với ~4 giây (hoặc ~8 giây cho phần mở đầu cùng bối cảnh), tổng 6 cảnh cho ~28.3s.
* **Chuyển động (`Observed`)**: Các cảnh có **hoạt ảnh nhân vật và hiệu ứng ánh sáng thực sự** (quay đầu, mở sách, bước đi, giơ tay, hạt sáng bay), kèm zoom cận nhanh ở Scene 5 — **không phải chỉ là ảnh tĩnh pan/zoom đơn thuần**.

---

## 6. Phân tích Âm thanh, Giọng đọc & Nhạc nền

* **Ngôn ngữ (`Observed`)**: Tiếng Việt tự nhiên, văn phong chiêm nghiệm ngắn gọn (~111 từ trong ~28.3s, tốc độ ước lượng `~3.9 từ/giây`).
* **Giọng đọc trong video mẫu (`Observed`)**:
  * Giới tính / chất giọng cảm nhận: **Giọng nam**, phát âm **miền Bắc**, nhịp điềm tĩnh, trầm ấm, đều đặn, nhấn vừa phải theo cụm ý.
* **Nhạc nền (`Observed`)**:
  * Nhạc nền nhẹ nhàng, sâu lắng (piano/ambient cảm xúc), chạy xuyên suốt video, âm lượng nhỏ hơn rõ rệt so với giọng đọc.
* **Đối chiếu với quy định Vạn Góc Nhìn (`Recommendation`)**:
  * Giữ nhịp điệu điềm tĩnh, truyền cảm, tỷ lệ phối âm giọng đọc nổi rõ trên nền nhạc (`~ -14 LUFS`, không clipping).
  * **Khác biệt bắt buộc theo Rule 4**: Vạn Góc Nhìn ưu tiên **giọng nữ tiếng Việt, ưu tiên phát âm miền Nam** (thay vì giọng nam miền Bắc như video mẫu). Chỉ chốt voice ID sau khi audition và được người dùng phê duyệt.

---

## 7. Những điểm chưa xác định (`Unknown`)

1. **Công cụ/Model gốc** đã tạo hình ảnh, hoạt ảnh 4s và giọng đọc của `video-example.mp4` (`Unknown` — không có metadata nhà cung cấp trong file).
2. **Tên font chữ chính xác** của tiêu đề, phụ đề và watermark `"Ngẫm"` (`Unknown`).
3. **Tên bản nhạc nền và tình trạng bản quyền** của bản nhạc trong video mẫu (`Unknown` — tuyệt đối không tái sử dụng trực tiếp audio từ video mẫu).
4. **Quyết định thiết kế nhân vật chính thức của Vạn Góc Nhìn**: Người dùng muốn giữ nguyên nhân vật **trắng tối giản toàn thân (như video mẫu)** hay vẫn muốn thêm dấu ấn riêng (như **áo hoodie xanh** đã nhắc trong concept cũ của `consistent-cartoon-storyboard`)?

---

## 8. Đề xuất cấu hình & Cổng phê duyệt (`Acceptance Checks`)

### Kiểm tra chấp nhận của bản phân tích
- [x] Mọi thông số kỹ thuật, tọa độ bố cục, phân cảnh và lời thoại đều đối chiếu trực tiếp từ `videos/video-example.mp4`.
- [x] Các điểm chưa xác định (`Unknown`) được tách riêng, không suy đoán.
- [x] Phân biệt rõ học hỏi phong cách thị giác/nhịp dựng với việc không sao chép nội dung, giọng đọc, nhạc hay watermark `"Ngẫm"`.
- [ ] **Chờ người dùng phê duyệt**:
  1. Xác nhận bố cục 9:16 letterbox 16:9 nền đen + tiêu đề trên + phụ đề dưới (scale lên `1080×1920`).
  2. Chốt thiết kế nhân vật chính: **trắng tối giản như video mẫu** hay **kết hợp nhận diện riêng (vd. hoodie xanh)**?
  3. Xác nhận mức độ chuyển động mục tiêu ở MVP: **Image-to-Video (hoạt ảnh giống mẫu)** hay **2D illustrations + motion/transitions (Ken Burns + overlay)** rồi nâng cấp I2V ở phase sau?

> Sau khi bạn phê duyệt bản phân tích này, bước tiếp theo mới tạo **Style Profile có phiên bản (editable config)** và audition giọng nữ miền Nam.
