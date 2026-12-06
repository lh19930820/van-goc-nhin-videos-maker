# Provider Comparison Review — Nhật ký rà soát (Phase 6)

> **Tài liệu đã cập nhật**: [provider-comparison.md](provider-comparison.md)

---

## 1. Các điểm đã sửa để đảm bảo tính trung thực
1. **Phân loại 4 trạng thái (`VERIFIED`, `PARTIALLY VERIFIED`, `PROPOSED`, `BLOCKED`)**:
   * Hạ trạng thái **AI Image Gen**, **2D Animation**, **Edge TTS**, **Subtitle Alignment** từ "đã kiểm chứng" xuống **`PARTIALLY VERIFIED`** vì mới thử nghiệm ở mức mẫu/PoC đơn lẻ, chưa kiểm chứng API production tự động, quota SLA hoặc quyền thương mại.
   * Ghi rõ **AI I2V** và **Music Library** đang ở trạng thái **`BLOCKED`** (chưa có API miễn phí không watermark / chưa có kho nhạc bản quyền).
2. **Làm rõ 2D Animation**: Tách 5 lớp (`Canvas/RGBA`, `SVG`, `Rigging System`, `Animation Engine`, `FFmpeg Rendering`) và bổ sung đặc tả 10 hành động MVP cho Concept A; bỏ tuyên bố "0% biến dạng" nếu chưa có unit test hình học.
3. **Làm rõ Subtitle Alignment**: Nêu rõ `silencedetect` chỉ đo khoảng lặng, không phải speech alignment; đề xuất **Local Whisper** + align với `ScriptVersion.subtitle_text`.
4. **Rà soát Giấy phép & FFmpeg**:
   * Ghi rõ bản FFmpeg đang cài trên máy là `9.0.2-full_build-www.gyan.dev` (**GPL v3** với `--enable-gpl --enable-version3 --enable-libx264`), phân biệt GPL vs LGPL tùy cấu hình build.
   * Cảnh báo **Edge TTS** chưa có đảm bảo quyền thương mại chính thức, và đề xuất chuyển font từ `Segoe UI` (hệ thống Windows) sang font mở **OFL** (`Be Vietnam Pro` / `Noto Sans`).

---

## 2. Final Hardening
* Đã chốt **Drizzle ORM + Node 24 `node:sqlite`** (`VERIFIED` từ Phase 7A), bỏ Prisma khỏi lựa chọn ngang hàng.
* Bổ sung tiêu chí nghiệm thu 10 hành động 2D Rig, phân biệt ASR vs Forced Alignment vs Subtitle Generation, chi tiết build/license FFmpeg `9.0.2-full_build`, và 8 thành phần `inputHash`.
