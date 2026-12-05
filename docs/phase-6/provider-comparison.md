# Provider Comparison & Technology Evaluation (Phase 6 — Upgraded)

> **Quy tắc phân loại**:
> * `VERIFIED`: Đã chạy thử thực tế, có kết quả và bằng chứng đo được.
> * `PARTIALLY VERIFIED`: Đã thử một phần, chưa kiểm chứng toàn bộ (ví dụ mới thử 1 cảnh, chưa kiểm chứng API/quota/thương mại).
> * `PROPOSED`: Mới là đề xuất, chưa chạy thử.
> * `BLOCKED`: Có rủi ro hoặc điều kiện chưa đáp ứng (ví dụ thiếu API key, yêu cầu trả phí, thiếu bản quyền).

---

## 1. Bảng đánh giá công nghệ & Trạng thái kiểm chứng

| Thành phần | Công nghệ / Giải pháp | Trạng thái | Bằng chứng / Giới hạn thực tế | Giấy phép & Thương mại |
|---|---|---|---|---|
| **Backend** | Node.js + TypeScript (`strict: true`) | `PROPOSED` | Chưa khởi tạo codebase ứng dụng | MIT (Node/TS) — cần kiểm tra từng package khi cài |
| **Frontend Dashboard** | Next.js / React | `PROPOSED` | Chưa xây dựng | MIT |
| **Database** | SQLite (Prisma/Drizzle) | `PROPOSED` | Chưa tạo database | SQLite Public Domain; ORM MIT/Apache-2.0 |
| **File Storage** | Local Filesystem | `VERIFIED` | Đã lưu/đọc toàn bộ assets, audio, MP4 trong Phase 2–5 | Nội bộ |
| **AI Image Gen** | `ImageGenerationProvider` (qua tool tạo ảnh) | `PARTIALLY VERIFIED` | **Đã kiểm chứng**: Tạo 5/5 cảnh giữ Concept A từ `official-character-reference.jpg`. **Chưa kiểm chứng**: API production tự động, quota SLA (đã gặp `429`), quyền thương mại | **Chưa xác minh** điều khoản thương mại & quota production |
| **AI Image-to-Video** | `ImageToVideoProvider` | `BLOCKED` | Chưa chạy thử; không có API miễn phí không watermark/không thẻ | Yêu cầu trả phí -> dừng chờ duyệt nếu dùng |
| **2D Animation** | Node.js RGBA/SVG Rig -> FFmpeg | `PARTIALLY VERIFIED` | Đã chạy thử 1 cảnh 4s (`scene-01-animation-test.mp4`), chưa có bộ Rig & Animation Engine đầy đủ | Tự sở hữu code rig; cần kiểm tra font & FFmpeg license |
| **TTS** | Microsoft Edge TTS (`vi-VN-NamMinhNeural`, `rate=0%`) *(khóa)* | `PARTIALLY VERIFIED` | Đã tạo MP3 `16.01s`, nhưng từng gặp lỗi `1006` | **Rủi ro ToS**: Endpoint không chính thức, **không đảm bảo quyền thương mại** |
| **Subtitle Alignment** | `ffmpeg silencedetect` (hiện tại) / **Local Whisper** (đề xuất) | `PARTIALLY VERIFIED` | `silencedetect` **chỉ đo khoảng lặng, không phải speech alignment**; chưa PoC Whisper | Whisper (MIT) |
| **FFmpeg Rendering** | `ffmpeg 9.0.2-full_build-www.gyan.dev` | `VERIFIED` | Đã render `1080×1920`, 30fps, H.264, AAC, `drawtext`, `subtitles` | **GPL v3** (`--enable-gpl --enable-version3 --enable-libx264`). Dùng CLI độc lập khác với link thư viện tĩnh |
| **Font tiếng Việt** | `Segoe UI` (đã test) / **Be Vietnam Pro / Noto Sans** (đề xuất) | `PARTIALLY VERIFIED` | `Segoe UI` hiển thị đủ dấu trên Windows, nhưng là font hệ thống Microsoft | Nên chuyển sang **OFL** (Be Vietnam Pro / Noto Sans) cho thương mại |
| **Nhạc nền** | `MusicLibraryProvider` | `BLOCKED` | Chưa có file nhạc có giấy phép thương mại rõ ràng trong workspace | Bắt buộc có license thương mại trước khi bật |

---

## 2. Phân tách Kiến trúc 2D Animation & Bộ Rig Concept A

### 2.1. Phân biệt 5 lớp công nghệ 2D
1. **Canvas / RGBA**: Bề mặt vẽ pixel (ví dụ `node-canvas` hoặc buffer RGBA) để xuất từng frame hình ảnh.
2. **SVG**: Định dạng vector giữ nét mực đen sắc nét ở mọi độ phân giải, dễ tách nhóm `<g id="head">`, `<g id="left-arm">`.
3. **Rigging System**: Cấu trúc xương/khớp của Concept A (khóa tỷ lệ đầu tròn `1:2.5`, thân nét đơn, tay bao tay, chân bán nguyệt, gốc tọa độ khớp vai/hông/cổ).
4. **Animation Engine**: Bộ nội suy keyframe (`lerp`, `ease-in-out`, `blink`, `loop`) điều khiển góc xoay/tọa độ của từng khớp theo thời gian.
5. **FFmpeg Rendering**: Chỉ nhận chuỗi frame hoặc video đã render để ghép nền, audio, phụ đề và xuất MP4.

> **Lưu ý**: Không tuyên bố "0% biến dạng" chỉ vì dùng 2D; phải kiểm chứng bằng unit test hình học (độ dài xương không đổi, bán kính đầu cố định, khớp nối không đứt đoạn).

### 2.2. Danh sách 10 hành động MVP cho Stickman Concept A

| Hành động | Input Pose | Output Pose | Khớp tham gia | Thời lượng | Easing | Lặp? | Giữ hình học |
|---|---|---|---|---|---|---|---|
| `idle_breathing` | Đứng/ngồi trung tính | Nhấp nhô nhẹ | Vai, đầu, thân | `2.0s` | `sine` | Có | Giữ cố định chiều dài thân |
| `walking` | Đứng nghiêng | Bước chân xen kẽ | Hông, gối, cổ chân, vai, khuỷu tay | `1.0s/chu kỳ` | `linear` / `sine` | Có | Chiều dài đùi + cẳng chân bất biến |
| `running` | Nghiêng người tới trước | Sải chân & đánh tay nhanh | Toàn thân, hông, gối, vai, khuỷu | `0.6s/chu kỳ` | `sine` | Có | Giữ góc đầu tròn & tỷ lệ `1:2.5` |
| `sitting` | Đứng | Ngồi trên ghế/sàn | Hông, gối | `0.8s` | `ease-in-out` | Không | Gập khớp gối, không co ngắn xương |
| `pointing` | Tay xuôi | Cánh tay duỗi chỉ hướng | Vai, khuỷu, bàn tay bao tay | `0.6s` | `ease-out` | Không | Giữ nguyên bàn tay bao tay |
| `head_nod` | Đầu thẳng | Cúi gật xuống rồi nâng lên | Cổ, mặt (mắt/mày) | `0.8s` | `ease-in-out` | Tùy chọn | Tịnh tiến cụm mặt trên hình tròn cố định |
| `head_turn` | Chính diện | Xoay nhẹ sang trái/phải | Cụm mắt/mày/miệng | `0.7s` | `ease-in-out` | Không | Đường tròn đầu giữ nguyên bán kính |
| `bowing` | Ngồi/đứng thẳng | Cúi gập đầu buồn | Cổ, vai, cụm mặt | `1.5s` | `ease-in-out` | Không | Không làm méo đường tròn đầu |
| `thinking` | Đứng/ngồi | Tay đưa lên cằm, mày nhíu | Vai, khuỷu, bàn tay, lông mày | `1.0s` | `ease-out` | Giữ | Giữ nét đơn & tay bao tay |
| `disappointed` | Trung tính | Vai xệ, đầu cúi, miệng buồn | Vai, cổ, lông mày, miệng | `1.2s` | `ease-in-out` | Không | Không thay đổi độ dày nét mực |

---

## 3. Đề xuất Subtitle Alignment cho MVP tiếng Việt
* **Thực tế**: `ffmpeg silencedetect` **chỉ phát hiện khoảng lặng**, không biết từ nào đang được nói — dễ sai lệch nếu người đọc nói liền mạch không nghỉ giữa 2 câu.
* **Giải pháp đề xuất (Miễn phí & Local)**: Dùng **Local Whisper** (`whisper.cpp` / `faster-whisper` hoặc filter `whisper` tích hợp sẵn trong bản `ffmpeg 9.0.2` hiện có) để lấy mốc thời gian cấp từ/cụm, sau đó **khớp cưỡng bức (align)** với văn bản chuẩn dấu trong `ScriptVersion.subtitle_text` để không bị sai chính tả tiếng Việt.
