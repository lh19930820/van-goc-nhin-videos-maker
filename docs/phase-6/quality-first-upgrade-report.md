# Quality-First Architecture Upgrade Report

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Không viết code, không chạy API trả phí, không chuyển Phase 7B.2).*

---

## 1. Các tài liệu đã tạo & cập nhật
* **Tạo mới (`docs/quality/`)**:
  * [vgn-quality-standard-v2.md](../quality/vgn-quality-standard-v2.md) — Rubric 100 điểm (7 Category + Minimum + 11 Critical Hard-Fail Rules).
  * [ai-reviewer-spec.md](../quality/ai-reviewer-spec.md) — 9 AI Production Roles & `QualityReviewReport` chống ảo giác đánh giá.
  * [quality-improvement-loop.md](../quality/quality-improvement-loop.md) — Vòng lặp cải thiện (`maxRevisionRounds = 3`, stall detection) & Balanced Budget.
* **Cập nhật (`docs/phase-6/`)**: `quality-control-spec.md`, `production-workflow.md`, `production-pipeline-architecture.md`, `provider-comparison.md`, `database-design.md`, `implementation-roadmap.md`.

## 2. Quyết định kiến trúc thay đổi & Giữ nguyên
* **Thay đổi / Bổ sung (`PROPOSED`)**: Thêm tầng **Independent Quality Reviewer** (100-point rubric), **Quality Improvement Loop** có giới hạn vòng sửa & stall detection, và **Balanced Budget** (local QC trước, `inputHash` cache, per-job budget limit, không fallback sang provider đắt hơn).
* **Giữ nguyên 100% (`VERIFIED` / `PARTIALLY VERIFIED` từ Phase 6)**: Stickman **Concept A** (`official-character-reference.jpg`), phong cách đen trắng + nền tối ánh sáng vàng ấm nhẹ, `1080×1920` `30fps` H.264/AAC, Edge TTS `vi-VN-NamMinhNeural` (`rate=0%`), Hybrid AI + 2D + FFmpeg, và Facebook Publishing vẫn ở Phase 7E.

## 3. Database & Roadmap Impact
* **Database**: Đề xuất mở rộng `qc_reports` (JSON snapshot cho rubric/scores/evidence/provenance) và `reel_jobs` (`revision_attempts`, `cost_tracking_json`) ở Phase 7D+ — **chưa tạo migration**.
* **Roadmap**: Bổ sung tiêu chí Rubric 2.0 vào Acceptance Criteria của Phase 7B.2, 7C, 7D (giữ nguyên trạng thái hiện tại của các Phase).

## 4. Rủi ro, Chưa kiểm chứng & Nội dung cần phê duyệt
* **Chưa kiểm chứng (`NOT VERIFIED`)**: Độ chính xác chấm điểm thực tế của AI Reviewer trên video tiếng Việt; chi phí thực tế per-job khi chạy vòng lặp sửa.
* **Cần người dùng phê duyệt**: Rubric 100 điểm & ngưỡng Minimum, 11 Critical Hard-Fail Rules, `maxRevisionRounds = 3`, và đề xuất mở rộng DB cho Phase 7D+.
