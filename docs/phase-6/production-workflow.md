# Production Workflow — Quy trình 14 bước (Phase 6)

| Bước | Input | Output | Công nghệ dự kiến | Xử lý lỗi | Kiểm tra kết quả | Duyệt? |
|---|---|---|---|---|---|---|
| **1. Topic Input** | Chủ đề/ý tưởng (+ tài liệu tham khảo tùy chọn) | `JobRequest` đã validate | Node.js + Zod | Từ chối input rỗng/quá dài, trả lỗi rõ | Schema validation | Không |
| **2. Content Research** | `JobRequest` (nếu chủ đề cần dữ kiện thực tế) | `ResearchNotes` + nguồn | `LlmProvider` / Web Search | Bỏ qua có ghi chú nếu thuần chiêm nghiệm; timeout -> retry 1 lần | Có nguồn nếu nêu số liệu | Không |
| **3. Script Generation** | Chủ đề + `ResearchNotes` | `ScriptDraft` 5 nhịp (`20–34s`) | `LlmProvider` | Retry 2 lần nếu lỗi JSON/schema | Đủ trường `title`, `narration_vi`, `subtitle_text` | Tùy chọn |
| **4. Script Validation** | `ScriptDraft` | `ValidatedScript` | Rule engine + spell check | Trả về bước 3 kèm lý do nếu sai chính tả/quá dài | Kiểm tra số từ, dấu tiếng Việt, không cắt ý | Có (nếu mở gate) |
| **5. Storyboard** | `ValidatedScript` + `CharacterProfile` | `Storyboard` 5–6 cảnh | `LlmProvider` | Retry nếu thiếu cảnh/thiếu mô tả hành động | Mọi cảnh map 1-1 với đoạn thoại & có `animationType` | Không |
| **6. Character & Asset Gen** | `Storyboard` + `official-character-reference.jpg` | Ảnh `16:9` từng cảnh (hoặc nền tối) | `ImageGenerationProvider` | Lỗi `429`/timeout -> tạm dừng scene đó, retry riêng scene | Đủ file ảnh, đúng `16:9`, không chữ/watermark | Không |
| **7. Animation Gen** | Ảnh cảnh + `animationType` (`2D_RIG` hoặc `AI_I2V`) | Clip `16:9` `30fps` có chuyển động thật | **2D Rig (Node+FFmpeg)** *(đã kiểm chứng)* / `I2V` *(tùy chọn)* | Nếu `I2V` lỗi/méo nhân vật -> fallback có kiểm soát sang `2D_RIG` | Có chuyển động thực sự, 0% biến dạng Concept A | Không |
| **8. Voice Generation** | `narration_vi` | `voice.mp3` | **Edge TTS `vi-VN-NamMinhNeural` (`rate=0%`)** | Lỗi `1006` -> retry backoff tối đa 3 lần; vẫn lỗi -> `FAILED_VOICE` | File > 0 bytes, `ffprobe` đọc được, không cắt câu | Không |
| **9. Subtitle Generation** | `voice.mp3` + `subtitle_text` | `subtitles.srt` | `silencedetect` / `SpeechAlignmentProvider` | Lỗi alignment -> báo lỗi rõ, không chia đều thời gian | Timestamp tăng dần `0..duration`, giữ nguyên dấu | Không |
| **10. Music Selection** | Mood của kịch bản | `music.mp3` + `licenseMetadata` | `MusicLibraryProvider` | Không có nhạc hợp lệ bản quyền -> xuất bản không nhạc (ghi `WARN`) | Có record nguồn & quyền thương mại | Không |
| **11. Video Composition** | Clips cảnh + `voice.mp3` + `subtitles.srt` + `music` | `temp-reel.mp4` (`1080×1920`, 30fps) | **FFmpeg** *(đã kiểm chứng)* | Lỗi render -> giữ log & tài sản trung gian | Render exit code 0, file non-empty | Không |
| **12. Quality Control** | `temp-reel.mp4` + `QcConfig` | `QcReport` (`PASS`/`FAIL`) | `ffprobe` + `ffmpeg` (`volumedetect`, `blackdetect`, `freezedetect`) | `FAIL` -> không promote, báo rõ cảnh/tiêu chí lỗi | Đạt 10/10 tiêu chí QC | Không |
| **13. Preview & Approval** | `temp-reel.mp4` + `QcReport` | `APPROVED` / `REJECTED` (kèm scene cần sửa) | Dashboard Preview *(Phase 7+)* | Nếu Reject cảnh N -> quay lại bước 6/7 chỉ cho cảnh N | Người dùng xem và bấm duyệt | **Bắt buộc** |
| **14. Export** | Video đã `APPROVED` | `final-reel.mp4` sẵn sàng đăng thủ công | Local/Cloud Storage | Lỗi copy/promote -> retry | File cuối khớp hash `temp-reel.mp4` | Không |
