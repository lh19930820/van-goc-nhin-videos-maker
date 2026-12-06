# Database Final Hardening Report

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Chỉ cập nhật `database-design.md`, không viết code hoặc tạo migration).*

---

## 1. Tổng kết Thiết kế Cuối cùng
* **Tổng số bảng**: **15 bảng** (`14` bảng vận hành chính + `1` bảng `legacy_migration_archives`).
* **Hardening `asset_records` & `video_asset_usages`**: Phân biệt 4 loại asset (`GLOBAL_ASSET`, `SCENE_ASSET`, `AUDIO_ASSET`, `OTHER_JOB_ASSET`), `license_status_snapshot`, khóa checksum & phạm vi Job/Global.
* **Hardening `revision_attempts`**: Composite FK `(script_version_id, job_id) -> script_versions`, `previous_video_version_id`/`previous_review_id` `NOT NULL`, `result_video_version_id` `NULLABLE`.
* **Hardening Export & Approval Gate**: `CHECK` cho `RELEASED`/`EXPORT_FAILED`, tách rạch ròi `AUTOMATED_QC` / `AI_INDEPENDENT_REVIEW` / `HUMAN_REVIEW` / `approval_records`.
* **Migration `0004`**: SQL không tự `BEGIN`/`COMMIT`; `migrate.ts` quản lý `PRAGMA foreign_keys = OFF/ON`, preflight, archive `legacy_migration_archives`, `foreign_key_check` trước `COMMIT`, và `ROLLBACK` khi lỗi.

## 2. Trạng thái Kiểm chứng
* **`VERIFIED`**: 9 bảng Phase 7A (`0000`..`0003`) & `migrate.ts` atomic runner.
* **`PROPOSED` / `NOT VERIFIED`**: 5 bảng Quality-First + `legacy_migration_archives` + Migration `0004` (chưa tạo/chạy migration).
