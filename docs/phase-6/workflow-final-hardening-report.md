# Production Workflow Final Hardening Report

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Chỉ cập nhật `production-workflow.md`, không viết code hoặc tạo migration).*

---

## 1. Phân loại Trạng thái
* **`VERIFIED`**: Bước 1 (`reel_jobs`), Bước 4 (`ScriptQualityValidator`), Bước 11 (FFmpeg `1080×1920`).
* **`PARTIALLY_VERIFIED`**: Bước 3 (`ScriptService` với mock LLM), Bước 6 (Image Gen Concept A), Bước 7 (2D Rig 1 cảnh), Bước 8 (Edge TTS `vi-VN-NamMinhNeural`).
* **`PROPOSED`**: Job State `RELEASED`, tách `HUMAN_REVIEW` vs `Human Approval`, Subtitle Forced Alignment, Export trên `video_versions` MVP.
* **`NOT VERIFIED`**: Chạy thực tế end-to-end 16 bước.
