# Database Design Review — Nhật ký hoàn thiện (Phase 6)

> **Tài liệu đã cập nhật**: [database-design.md](database-design.md)

---

## 1. Các thay đổi đã thực hiện
1. **Giữ nguyên 8 bảng gốc + bổ sung `scene_attempts`** (tổng 9 bảng cho MVP, dùng SQLite + Prisma/Drizzle).
2. **Gắn `scene_records` với `script_version_id`** (`UNIQUE(script_version_id, scene_index)`): bảo đảm sửa kịch bản sang version mới không ghi đè cảnh của version cũ.
3. **Thêm `scene_attempts`** (`UNIQUE(scene_id, attempt_number)`): lưu lịch sử từng lần sinh/retry cảnh kèm `input_snapshot_json`, `output_asset_path`, `error_message`, `started_at`, `completed_at`.
4. **Thêm `reel_jobs.config_snapshot_json`**: khóa snapshot cấu hình Fanpage tại thời điểm tạo Job.
5. **Đồng bộ `qc_reports` & `approval_records`**:
   * `qc_reports` dùng đúng `overall_status` (`APPROVED` | `REJECTED` | `PENDING_REVIEW`) và 4 trạng thái từng check trong `quality-control-spec.md`.
   * `approval_records` bắt buộc liên kết `script_version_id`, `qc_report_id`, `video_version`, và `approved_by`.
6. **Nâng cấp `audio_assets`**: Thêm `script_version_id`, `rate`, `file_checksum`, `license_metadata_json`.
7. **Quyết định không thêm `asset_records` ở MVP**: Trong MVP chỉ có ảnh/clip theo cảnh (`scene_records` / `scene_attempts`) và audio (`audio_assets`), chưa có kho tài sản dùng chung đa job. Thêm `asset_records` lúc này sẽ gây thừa bảng (over-engineering); có thể tách khi mở rộng Phase sau.
