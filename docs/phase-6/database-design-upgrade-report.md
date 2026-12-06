# Database Design Upgrade Report (Quality-First 2.0)

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Chỉ cập nhật tài liệu, chưa sửa code hoặc tạo migration).*

---

## 1. Phân loại Trạng thái
* **`VERIFIED` (Phase 7A)**: 9 bảng nền tảng (`0000_init.sql`..`0003_script_version_metadata.sql`), Drizzle ORM + Node 24 `node:sqlite`, `PRAGMA foreign_keys = ON`, `WAL`, `busy_timeout = 5000`, `lease_generation` fencing, composite FKs.
* **`PROPOSED` (Phase 7C/7D)**: 4 bảng mới (`video_versions`, `revision_attempts`, `provider_usage_records`, `asset_records`) và nâng cấp `qc_reports` + `approval_records`.
* **`NOT VERIFIED`**: Hiệu năng truy vấn thực tế khi có hàng nghìn `provider_usage_records` / `revision_attempts`.

---

## 2. Tóm tắt thay đổi chính
1. Tách rõ `video_versions` để `approval_records` và `qc_reports` khóa chặt với đúng phiên bản render.
2. Lưu lịch sử từng vòng cải thiện trong `revision_attempts` và chi phí từng lần gọi provider trong `provider_usage_records` (`KNOWN | UNKNOWN`).
3. Quản lý quyền thương mại trong `asset_records` (`INTERNAL_TEST | PRODUCTION_ELIGIBLE | BLOCKED`) kèm `license_evidence_json`.
