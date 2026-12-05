# 06. Voice & Subtitle Engine — Giọng đọc tiếng Việt & Phụ đề đồng bộ

> **Skill tham chiếu**: [vietnamese-voiceover-subtitles/SKILL.md](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/.agents/skills/vietnamese-voiceover-subtitles/SKILL.md)

---

## 1. Nhiệm vụ
Tạo file âm thanh lời thuyết minh tiếng Việt tự nhiên từ kịch bản đã duyệt và sinh bộ phụ đề tiếng Việt có dấu đồng bộ chính xác theo thời gian nói thực tế.

---

## 2. Yêu cầu giọng đọc & Quy trình Audition bắt buộc
* **Ưu tiên giọng đọc**: Nữ tiếng Việt, **ưu tiên phát âm miền Nam**, sắc thái ấm áp, rõ chữ, điềm tĩnh, phù hợp nội dung chiêm nghiệm ngắn.
* **Khác biệt với video mẫu**: Video mẫu (`videos/video-example.mp4`) dùng giọng **nam miền Bắc**. Vạn Góc Nhìn học hỏi **nhịp độ điềm tĩnh (~3.8–4.0 từ/giây) và sự rõ ràng**, nhưng **không dùng giọng nam** làm mặc định và phải audition để chốt giọng nữ miền Nam theo Rule 4.
* **Không tin nhãn provider một cách mù quáng**: Nhãn hoặc voice ID không chứng minh được giọng miền Nam chuẩn. Bắt buộc chạy quy trình **Voice Audition**:
  1. Dùng cùng một đoạn văn mẫu tiếng Việt chuẩn của Vạn Góc Nhìn (chứa từ ngữ đời thường, dấu hỏi/ngã, vài từ dễ phát âm sai).
  2. Tạo audio mẫu cho từng giọng ứng viên qua `TtsProvider`.
  3. Trình người dùng nghe và phê duyệt; lưu `voiceId`, `provider`, thông số tốc độ/pitch, ngày duyệt và điều khoản thương mại vào `VoiceProfile` config (tuyệt đối không hardcode `voiceId` trong code).
* **Xác minh thương mại & độ ổn định**: Endpoint miễn phí/không chính thức không được coi là đủ chuẩn production; phải ghi rõ rate limit và quyền sử dụng thương mại.

---

## 3. Tạo Voiceover & Trích xuất/Đồng bộ Phụ đề
1. **Input**: Luôn dùng `narration_vi` từ phiên bản kịch bản cuối cùng đã duyệt (nếu kịch bản sửa đổi, bắt buộc tái tạo audio và phụ đề).
2. **Metadata lưu trữ**: `audioAssetId`, `provider`, `voiceProfileVersion`, `durationSeconds`, `sampleRate`, `channels`, `ttsJobId`.
3. **Đồng bộ phụ đề theo audio thực tế (`SpeechAlignmentProvider`)**:
   * **Cấm tuyệt đối**: Không tính thời gian phụ đề bằng cách lấy tổng thời lượng chia đều theo số câu/ký tự.
   * **Ưu tiên**: Dùng word-level timestamps từ TTS (nếu provider hỗ trợ chính xác) hoặc chạy forced alignment / STT alignment trên file audio đã tạo để lấy mốc từng từ.
   * **Nếu chỉ có phrase-level timestamps**: Phải xác minh bằng kiểm tra phát lại / đối chiếu biên âm thanh.
4. **Chuẩn trình bày phụ đề tiếng Việt**:
   * Giữ nguyên văn nghĩa và dấu thanh từ `subtitle_text` đã duyệt (không để STT tự sửa thành lỗi đồng âm sai chính tả).
   * Chia thành cụm ngắn dễ đọc (1–2 dòng, ~4–8 từ/dòng theo nhịp video mẫu), không hiển thị đoạn văn dài.
   * Đặt đúng vùng vị trí, font, kích thước và safe area trong `StyleProfile`.
5. **Xử lý lỗi rõ ràng**: Lỗi voice không khả dụng, timeout, audio rỗng/hỏng, phát âm sai nghiêm trọng hoặc alignment lệch phải trả trạng thái lỗi rõ để sửa/thử lại, không bỏ qua.

---

## 4. Hạng mục cần PoC kiểm chứng thực tế
1. Thử nghiệm ít nhất 2–3 TTS provider hỗ trợ tiếng Việt (giọng nữ miền Nam) với đoạn văn Vạn Góc Nhìn thực tế để kiểm tra lỗi ngắt nghỉ, phát âm dấu hỏi/ngã, từ mượn, số/ký tự viết tắt.
2. Kiểm chứng độ khớp mili-giây giữa word-level alignment và bản ghi âm thực tế khi phụ đề dài ~24–30s.
