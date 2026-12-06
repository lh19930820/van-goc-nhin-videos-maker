# Phase 7A — Database Hardening Report

> **Trạng thái**: **PASS** — Đã khắc phục toàn bộ 5 vấn đề trong `phase-7a-database-review.md`. Dừng lại chờ người dùng review và xác nhận trước khi sang Phase 7B.

---

## 1. Các file đã thay đổi / bổ sung
1. [0001_hardening.sql](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/db/migrations/0001_hardening.sql) — Migration mới (giữ nguyên `0000_init.sql`), dùng SQLite table-rebuild bảo toàn 100% dữ liệu cũ:
   * Bổ sung đầy đủ `CHECK` constraints khớp `src/domain/schemas.ts` (`retry_count >= 0`, `attempt_number > 0`, `scene_index >= 0`, `duration_s > 0`, `estimated_duration_s > 0`, `is_approved IN (0, 1)`, và toàn bộ enum).
   * Bổ sung composite `UNIQUE` (`uq_script_id_job`, `uq_qc_id_job_script_video`) và **composite foreign keys** ngăn lệch `job_id` giữa `scene_records`, `audio_assets`, `qc_reports`, `approval_records`, và khóa `approval_records.video_version` khớp `qc_reports.video_id`.
2. [client.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/db/client.ts) — Bổ sung `PRAGMA busy_timeout = 5000;` trên mọi kết nối.
3. [migrate.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/db/migrate.ts) — Theo dõi `_migrations`, chạy tuần tự `0000_init.sql` -> `0001_hardening.sql`, và xác minh `PRAGMA foreign_key_check` không có lỗi.
4. [job-service.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/services/job-service.ts) — Làm `createReelJob` race-safe bằng `BEGIN IMMEDIATE` + bắt `UNIQUE constraint failed` trả về đúng job đã tồn tại mà không tạo duplicate log.
5. [phase7a-hardening.test.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/tests/phase7a-hardening.test.ts) — Bộ test thực tế trên SQLite (bao gồm file DB WAL).

---

## 2. Kết quả Build & Test thực tế
* `npm.cmd run build` (`tsc --noEmit`, `strict: true`): **PASS (0 lỗi)**.
* `npm.cmd test` (`vitest run`): **13/13 tests PASS** (`2` test files):
  * `tests/phase7a.test.ts`: **8/8 PASS** (`90ms`)
  * `tests/phase7a-hardening.test.ts`: **5/5 PASS** (`145ms`):
    * CHECK constraints từ chối enum/số âm sai — **PASS**
    * Composite FK từ chối `scene_records` lệch `job_id` — **PASS**
    * Composite FK từ chối `approval_records` sai `video_version` — **PASS**
    * Migration `0001` bảo toàn dữ liệu cũ, `PRAGMA foreign_key_check` = 0 lỗi, `busy_timeout = 5000` — **PASS**
    * Hai request đồng thời cùng `idempotencyKey` trả về cùng 1 `job.id` — **PASS**
