# Provider Comparison & Technology Evaluation (Phase 6 — Final Hardened)

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Không viết code, không đổi provider đã khóa).*
> **Phân loại**: `VERIFIED` | `PARTIALLY VERIFIED` | `PROPOSED` | `BLOCKED`.

---

## 1. Bảng đánh giá công nghệ & Trạng thái kiểm chứng

| Thành phần | Công nghệ / Giải pháp | Trạng thái | Bằng chứng / Giới hạn thực tế | Giấy phép & Thương mại |
|---|---|---|---|---|
| **Backend** | Node.js 24 + TypeScript (`strict: true`) + Zod | `VERIFIED` | Đã kiểm chứng `tsc --noEmit` (0 lỗi) & 33/33 tests PASS ở Phase 7A–7B.1 | MIT |
| **Database & ORM** | **Drizzle ORM + Node 24 `node:sqlite`** *(đã chốt)* | `VERIFIED` | Đã kiểm chứng 4 migrations + 20 DB tests trên SQLite file thật | MIT (Drizzle) / Node.js |
| **Frontend Dashboard** | Next.js / React | `PROPOSED` | Chưa xây dựng (Phase 7D) | MIT |
| **File Storage** | Local Filesystem | `VERIFIED` | Đã lưu/đọc toàn bộ assets, audio, MP4 | Nội bộ |
| **AI Image Gen** | `ImageGenerationProvider` | `PARTIALLY VERIFIED` | **Đã thử**: 5/5 cảnh Concept A. **Chưa kiểm chứng**: API automation, batch reliability, quota SLA (`429`), chi phí, commercial license | **Chưa xác minh** |
| **AI Image-to-Video** | `ImageToVideoProvider` | `BLOCKED` | Chưa có API miễn phí không watermark/không thẻ | Yêu cầu trả phí |
| **2D Animation** | Node.js SVG/Canvas Rig -> FFmpeg | `PARTIALLY VERIFIED` | Mới thử 1 cảnh 4s prototype; chưa có bộ test cho đủ 10 hành động MVP | Tự sở hữu code rig |
| **TTS** | Edge TTS (`vi-VN-NamMinhNeural`, `rate=0%`) *(khóa)* | `PARTIALLY VERIFIED` | Đã tạo MP3 `16.01s`, nhưng từng gặp lỗi `1006` | **Chưa đảm bảo** quyền thương mại |
| **Subtitle Alignment** | `silencedetect` (hiện tại) / **Forced Alignment PoC** (đề xuất) | `PARTIALLY VERIFIED` | `silencedetect` chỉ đo khoảng lặng; chưa PoC Forced Alignment | Whisper (MIT) |
| **FFmpeg Rendering** | `ffmpeg 9.0.2-full_build-www.gyan.dev` | `VERIFIED` | Đã render `1080×1920`, 30fps, H.264, AAC, `drawtext`, `subtitles` | **GPL v3** (xem mục 4) |
| **Font tiếng Việt** | `Segoe UI` (test) / **Be Vietnam Pro / Noto Sans** (đề xuất) | `PARTIALLY VERIFIED` | Nên dùng font **SIL OFL** khi phân phối/thương mại | SIL OFL |
| **Nhạc nền** | `MusicLibraryProvider` | `BLOCKED` | Chưa có file nhạc có giấy phép thương mại trong workspace | Bắt buộc có license |

---

## 2. Tiêu chí nghiệm thu 10 hành động 2D Rig MVP (`PARTIALLY VERIFIED`)
Mỗi hành động (`idle_breathing`, `walking`, `running`, `sitting`, `pointing`, `head_nod`, `head_turn`, `bowing`, `thinking`, `disappointed`) chỉ đạt `PASS` khi:
* **Input/Output Pose & Joint Constraints**: Khớp xoay nằm trong giới hạn sinh học, không đứt khớp.
* **Geometry Tests**: Bán kính đầu tròn `1:2.5`, chiều dài xương thân/tay/chân không đổi qua mọi frame.
* **Motion Continuity & Visual Evidence**: Xuất clip `30fps` mượt, có bằng chứng frame kiểm tra trực quan.

---

## 3. Phân biệt ASR, Forced Alignment & Subtitle Generation
* **ASR (Speech-to-Text)**: Nhận diện tự do từ audio -> dễ sai dấu hoặc sai từ đồng âm tiếng Việt.
* **Forced Alignment**: Căn chỉnh **văn bản chuẩn đã duyệt (`ScriptVersion.subtitle_text`)** vào audio thực tế để lấy timestamp cấp từ/cụm.
* **Subtitle Generation**: Định dạng thành `SRT`/`ASS` theo safe area.
* **Đề xuất PoC**: Dùng giọng `vi-VN-NamMinhNeural` (`rate=0%`) đã khóa, đo độ lệch timestamp, kiểm tra bỏ từ/thêm từ/sai dấu so với script chuẩn.

---

## 4. Chi tiết FFmpeg License & Phân phối
* **Exact version & source**: `ffmpeg version 9.0.2-full_build-www.gyan.dev` (nguồn `gyan.dev`).
* **Build configuration & linked libraries**: `--enable-gpl --enable-version3 --enable-static` (bao gồm `libx264`, `libass`, `libfreetype`, `whisper`).
* **Distribution model & obligations**: Hệ thống gọi FFmpeg qua CLI độc lập ở local; nếu đóng gói/phân phối kèm binary GPL v3 này ra ngoài cần rà soát nghĩa vụ GPL v3 (hoặc chuyển sang build LGPL).

---

## 5. Provider Routing & Cache (`inputHash`)
* `inputHash` (`SHA-256`) gồm: `inputContent`, `providerModelVersion`, `promptVersion`, `generationParams`, `characterReferenceChecksum`, `styleVersion`, `dependencyVersions`, `relevantConfig`.
* **Quy tắc**: Không fallback âm thầm sang provider có chi phí cao hơn khi chưa có `explicit user approval`.
