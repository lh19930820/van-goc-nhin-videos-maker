# Phase 6 Report — Tổng kết Thiết kế Pipeline (Final Review)

> **Kết luận**: **`READY_FOR_USER_APPROVAL`** *(Chưa tự động ghi `APPROVED`; chờ người dùng duyệt trước khi bắt đầu Phase 7A)*.
> **Thành phần đã khóa**: Stickman **Concept A** (`official-character-reference.jpg`), **Edge TTS `vi-VN-NamMinhNeural` (`rate=0%`)**, **Hybrid AI + 2D + FFmpeg** (`1080×1920`, `30 fps`, H.264, AAC).

---

## 1. Trạng thái kiểm chứng (`VERIFIED` / `PARTIALLY VERIFIED` / `PROPOSED`)
* **`VERIFIED`**: `FFmpeg 9.0.2-full_build-www.gyan.dev` (render `1080×1920`, 30fps, H.264, AAC, `volumedetect`, `silencedetect`, `ebur128`, `blackdetect`, decode check); `Local Filesystem`.
* **`PARTIALLY VERIFIED`**: `AI Image Gen` (5/5 cảnh Concept A, nhưng gặp `429` và chưa kiểm chứng API/commercial); `2D Rig Animation` (mới test 1 cảnh 4s prototype, chưa có SVG Rig & 10 hành động); `Edge TTS vi-VN-NamMinhNeural` (đã tạo MP3 nhưng từng lỗi `1006`, chưa xác minh ToS thương mại); `silencedetect` (chỉ đo khoảng lặng, không phải speech alignment); `Segoe UI` font.
* **`PROPOSED`**: Backend TypeScript `strict: true`, SQLite 9 bảng, Dashboard Preview/Approval, Local Whisper alignment, Font OFL (`Be Vietnam Pro` / `Noto Sans`), `AI Image-to-Video`, `MusicLibraryProvider`, `Facebook Publishing`.

---

## 2. Bảng Quyền Thương mại (Commercial Rights)

| Thành phần | Provider / Library | License / Terms | Xác minh | Quyền thương mại | Hạn chế & Việc cần làm trước Production |
|---|---|---|---|---|---|
| **TTS** | Microsoft Edge TTS | Endpoint nội bộ Edge Read Aloud | Chưa xác minh | **Chưa đảm bảo** | Rủi ro ToS & lỗi `1006`; cần xác nhận pháp lý hoặc đổi sang Cloud TTS chính thức |
| **LLM** | `LlmProvider` | Tùy provider chọn ở Phase 7B | Chưa chốt | Tùy gói API | Kiểm tra ToS thương mại & data privacy trước khi chạy |
| **AI Image Gen** | `ImageGenerationProvider` | Tùy provider | Chưa xác minh | **Chưa xác minh** | Xác minh điều khoản thương mại & quota SLA trước khi tự động hóa |
| **Font** | `Segoe UI` / `Be Vietnam Pro` | Windows System / SIL OFL | Đã kiểm tra loại | `OFL` cho phép thương mại | Thay `Segoe UI` bằng font `OFL` (`Be Vietnam Pro`/`Noto Sans`) |
| **Music** | `MusicLibraryProvider` | Chưa có file trong workspace | Chưa có | **Chưa có** | Bắt buộc nạp kho nhạc có license thương mại rõ ràng |
| **2D Rig** | Tự phát triển (Node/SVG) | Mã nguồn nội bộ | Nội bộ | **Có** (tự sở hữu) | Kiểm tra license từng npm package khi cài |
| **FFmpeg** | `ffmpeg 9.0.2-full_build` | **GPL v3** (`--enable-gpl --enable-version3 --enable-libx264`) | Đã kiểm tra build | Dùng tạo video đầu ra | Nếu phân phối kèm binary FFmpeg phải tuân thủ GPL v3 (hoặc đổi build LGPL) |

---

## 3. Rủi ro Vận hành
* **Provider timeout/failure**: Edge TTS `1006`, Image Gen `429` -> xử lý bằng bounded retry (`<= 3`), không retry vô hạn.
* **Job recovery & duplicate worker**: Atomic SQLite claiming, heartbeat `15s`, stale lock `120s` khi restart.
* **Asset & Approval invalidation**: Retry 1 scene giữ nguyên scene/audio khác nhưng bắt buộc re-render, re-QC và vô hiệu hóa `ApprovalRecord` cũ.
* **Storage, Security & Chi phí**: Cần chính sách dọn `temp-reel.mp4`/frames, lưu API key qua `.env` (không log secret), và kiểm soát chi phí bằng `2D_RIG` mặc định.
