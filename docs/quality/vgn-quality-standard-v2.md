# Vạn Góc Nhìn — Quality Standard 2.0 (Revised)

> **Trạng thái**: `READY_FOR_USER_REVIEW` (Chưa viết code, không tự động `APPROVED`).
> **Mục tiêu**: Chuẩn đánh giá 100 điểm cho Facebook Reels tiếng Việt (`1080×1920`, `30fps`, `~24s`).

---

## 1. Quality Decision States (5 trạng thái)
* **`PASS`**: Tổng điểm `>= 90`, mọi Category đạt `>= Minimum`, không có Critical Hard-Fail -> chuyển sang `PENDING_HUMAN_REVIEW` (không tự động `APPROVED`).
* **`NEEDS_IMPROVEMENT`**: Tổng điểm `80–89` **hoặc** có Category dưới `Minimum` nhưng **không** có Critical Hard-Fail -> kích hoạt **Quality Improvement Loop** (không kết thúc job ngay).
* **`HARD_REJECTED`**: Có ít nhất 1 **Critical Hard-Fail** hoặc tổng điểm `< 80` sau khi hết vòng cải thiện -> chặn ngay lập tức.
* **`PENDING_HUMAN_REVIEW`**: Chờ người dùng xem video thực tế (bao gồm cả trường hợp `PASS` hoặc `UNVERIFIABLE` cần `MANUAL_REVIEW`).
* **`APPROVED`**: Chỉ do **con người** xác nhận sau khi xem video thực tế.

---

## 2. Bảng điểm tổng (100 điểm) & Calibration Anchors

| Category | Weight | Minimum | Mức Tối đa (95–100%) | Mức Tốt (85–94%) | Mức Trung bình (70–84%) | Mức Yếu / Không đạt (<70%) |
|---|---:|---:|---|---|---|---|
| **1. Script & Emotional Impact** | 25 | 21 | Hook sắc, đa góc nhìn sâu, văn nói tự nhiên | Rõ ý, mượt, hơi an toàn | Có ý nhưng còn sáo rỗng/thiếu chiều sâu | Rời rạc, phán xét, sai chủ đề |
| **2. Voice & Narration** | 15 | 12 | Rõ chữ, truyền cảm, ngắt nghỉ tự nhiên | Rõ, đúng dấu, nhịp ổn | Hơi đều/máy ở 1–2 câu | Sai dấu, cắt chữ, khó nghe |
| **3. Visual & Character Consistency** | 15 | 12 | Chuẩn 100% Concept A, ánh sáng ấm đẹp | Nhất quán tốt, chi tiết phụ hơi lệch nhẹ | Lệch tỷ lệ nhẹ ở 1 cảnh | Méo nhân vật, sai phong cách |
| **4. Animation & Motion** | 15 | 11 | Chuyển động nhân vật mượt, có ý nghĩa | Chuyển động rõ, tự nhiên | Ít chuyển động, hơi cứng | Đứng hình / slideshow |
| **5. Editing & Pacing** | 10 | 8 | Nhịp kể cuốn, chuyển cảnh khớp lời | Nhịp ổn, chuyển cảnh mượt | Hơi chậm/nhanh ở 1 đoạn | Lệch nhịp, cắt đột ngột |
| **6. Subtitle & Audio Mix** | 10 | 8 | Khớp từng cụm nói, đủ dấu, `-14 LUFS` | Đồng bộ tốt, dễ đọc | Lệch nhẹ < 0.3s hoặc hơi dài | Sai chính tả, mất tiếng, clipping |
| **7. Brand & Technical Format** | 10 | 8 | `1080×1920` 30fps, safe area chuẩn, đủ license | Đạt chuẩn kỹ thuật & safe area | Sát mép safe area | Sai tỷ lệ/codec, có watermark |

> **Quy tắc bắt buộc**: Mọi điểm số phải kèm **lý do cụ thể** và **evidence reference**. Không được cho điểm mà không có bằng chứng.

---

## 3. Critical Hard-Fail Rules & Evidence Verification (`VERIFIED` | `FAILED` | `UNVERIFIABLE`)
*(Mỗi tiêu chí hard-fail phải có bằng chứng kiểm chứng; trạng thái `UNVERIFIABLE` **không bao giờ** được tự động xem là `PASS` — phải chuyển `PENDING_HUMAN_REVIEW`).*

| Critical Hard-Fail | Evidence bắt buộc | `VERIFIED` / `FAILED` / `UNVERIFIABLE` |
|---|---|---|
| Sai/thiếu lời thoại hoặc mất câu cuối | Bản script đã duyệt + audio/STT alignment log | Thiếu alignment -> `UNVERIFIABLE` |
| Voiceover bị cắt, mất đoạn, không nghe được | `volumedetect`, `silencedetect`, audio decode log | Lỗi decode/mute -> `FAILED` |
| Subtitle sai nội dung/dấu so với approved script | `subtitles.srt` + diff với `ScriptVersion.subtitle_text` | Sai dấu/thiếu từ -> `FAILED` |
| Video hỏng, sai `9:16` / `1080×1920` / `30fps` | `ffprobe` + full `ffmpeg -v error -f null -` decode | Lỗi decode/sai size -> `FAILED` |
| Watermark không được phép | `assetProvenance` + kiểm tra frame trực quan | Chưa quét frame -> `UNVERIFIABLE` |
| Vi phạm license / thiếu quyền asset | `licenseMetadata` + nguồn gốc file | Thiếu license -> `FAILED` / `UNVERIFIABLE` |
| Nhân vật Concept A biến dạng nghiêm trọng | Frame samples đối chiếu `official-character-reference.jpg` | Chưa inspect frame -> `UNVERIFIABLE` |
| Bịa đặt thông tin nghiêm trọng | `factualClaims` + nguồn xác minh | Không có nguồn -> `UNVERIFIABLE` |
| Dùng phiên bản script không được duyệt | `ReelJob` -> `ScriptVersion.status === 'APPROVED'` | Sai version -> `FAILED` |
