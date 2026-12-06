# Database Design Final Hardening Report

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Chỉ cập nhật tài liệu, không viết code hoặc tạo migration).*

---

## 1. Phân loại Trạng thái
* **`VERIFIED` (Phase 7A)**: 9 bảng MVP, `Drizzle ORM + Node 24 node:sqlite`, `migrate.ts` atomic runner, `lease_generation` fencing.
* **`PROPOSED` (Phase 7C/7D)**: Composite FKs cho `video_versions` / `qc_reports` / `approval_records` / `revision_attempts`, quan hệ `asset_records`, tách `qc_reports.overall_status` khỏi `approval_records.decision`, `CHECK` constraints (`score 0–100`, `confidence 0–1`, `cost >= 0`), và chiến lược migration `0004`.
* **`NOT VERIFIED`**: Chưa chạy migration `0004` thực tế (thuộc Phase 7C/7D).
