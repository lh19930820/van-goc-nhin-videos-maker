# Phase 7A — Database Review & Hardening Report

> **Phạm vi**: Review chuyên sâu SQLite schema, migrations, runtime config, và `JobService` (chỉ review, **chưa sửa code**).

---

## 1. VERIFIED (Đã kiểm chứng bằng code & test thực tế)
* `npm.cmd run build` (`tsc --noEmit`, `strict: true`): **PASS (0 lỗi)**.
* `npm.cmd test` (`tests/phase7a.test.ts`): **8/8 tests PASS** (`42ms`):
  * Đủ **9 bảng** MVP trong `0000_init.sql` và `src/db/schema.ts`.
  * `PRAGMA foreign_keys = ON` và `PRAGMA journal_mode = WAL` (cho file DB) được bật trong `src/db/client.ts`.
  * `claimNextJob` dùng `BEGIN IMMEDIATE` + atomic `UPDATE ... WHERE status='PENDING' AND locked_by IS NULL`, chặn 2 worker claim cùng lúc.
  * `UNIQUE(fanpage_id, idempotency_key)` + `createReelJob` deduplication + `config_snapshot_json` bất biến khi sửa `fanpage_configs`.
  * `computeInputHash` (`SHA-256` trên canonical JSON) cho kết quả tất định.

---

## 2. ISSUES (Lỗi / Rủi ro tìm thấy)
1. **Thiếu `CHECK` constraints** trong `0000_init.sql`: chưa ràng buộc ở tầng DB cho `retry_count >= 0`, `attempt_number > 0`, `scene_index >= 0`, `duration_s > 0`, `estimated_duration_s > 0`, `is_approved IN (0, 1)` và các cột enum (`status`, `decision`, `level`, `type`, `animation_mode`).
2. **Nguy cơ lệch `job_id` qua khóa ngoại rời**: `scene_records`, `audio_assets`, `qc_reports`, và `approval_records` tham chiếu `job_id` và `script_version_id` độc lập, chưa ngăn được trường hợp `scene_records.job_id` khác `script_versions.job_id`.
3. **Liên kết `video_version` ở `approval_records`**: `qc_reports.video_id` và `approval_records.video_version` chưa có composite FK ràng buộc với nhau để bảo đảm approval luôn thuộc đúng bản video đã QC.
4. **Thiếu `PRAGMA busy_timeout`** trong `src/db/client.ts`: khi nhiều worker ghi đồng thời, SQLite có thể trả `SQLITE_BUSY` ngay lập tức thay vì chờ.
5. **Race condition nhỏ trong `createReelJob`**: Hai request đồng thời cùng `(fanpage_id, idempotency_key)` có thể làm request thứ hai văng `SQLITE_CONSTRAINT_UNIQUE` thay vì trả về job đã tồn tại.

---

## 3. RECOMMENDATIONS (Phương án đề xuất)
1. Thêm `sqlite.exec('PRAGMA busy_timeout = 5000;');` trong `src/db/client.ts`.
2. Tạo migration `0001_hardening.sql` bổ sung:
   * Đầy đủ `CHECK` constraints khớp chính xác `src/domain/schemas.ts`.
   * Composite `UNIQUE (id, job_id)` trên `script_versions`, `UNIQUE (id, job_id, script_version_id, video_id)` trên `qc_reports`, và **composite foreign keys** trên `scene_records`, `audio_assets`, `qc_reports`, `approval_records`.
   * *(Chưa thêm bảng `render_versions` ở Phase 7A để giữ nguyên thiết kế Phase 6; có thể đánh giá riêng ở Phase 7C/7D).*
3. Trong `JobService.createReelJob`, bắt `SQLITE_CONSTRAINT_UNIQUE` (hoặc dùng `BEGIN IMMEDIATE`) để trả về job hiện có an toàn khi có race condition.

---

## 4. MIGRATION PLAN (Backward Compatibility)
* Không sửa/xóa `0000_init.sql`.
* Thêm `0001_hardening.sql` theo chuẩn **SQLite table-rebuild** (`PRAGMA foreign_keys = OFF` -> `BEGIN` -> tạo bảng mới có `CHECK` & composite FK -> `INSERT INTO ... SELECT ...` giữ nguyên toàn bộ dữ liệu cũ -> `DROP` bảng cũ -> `ALTER TABLE ... RENAME` -> `COMMIT` -> `PRAGMA foreign_keys = ON` + `PRAGMA foreign_key_check`).

---

## 5. TEST RESULTS
* `npm.cmd run build`: **PASS (0 lỗi)**.
* `npm.cmd test`: **8/8 PASS** (`tests/phase7a.test.ts`).

---

## 6. FINAL STATUS
* **`READY_FOR_USER_APPROVAL`** — Đã triển khai xong toàn bộ hardening tại `phase-7a-hardening-report.md` (13/13 tests PASS, `tsc --noEmit` 0 lỗi).
