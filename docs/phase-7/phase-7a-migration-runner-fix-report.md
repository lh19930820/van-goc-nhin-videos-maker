# Phase 7A — Migration Runner Correction Report

> **Trạng thái**: **PASS** — Đã khắc phục toàn bộ lỗi atomicity trong `src/db/migrate.ts` và kiểm chứng trên SQLite file thật. Dừng lại chờ người dùng review.

---

## 1. Các file đã thay đổi / bổ sung
1. [migrate.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/db/migrate.ts):
   * **Transaction Boundary mới**: `migrate.ts` quản lý toàn bộ `BEGIN IMMEDIATE` -> `preflightHardeningCheck` -> `sql` -> `PRAGMA foreign_key_check` -> `INSERT INTO _migrations` -> `COMMIT` (hoặc `ROLLBACK` nếu bất kỳ bước nào lỗi).
   * **Foreign key handling**: Chỉ tắt `PRAGMA foreign_keys = OFF` ngoài transaction khi chạy `0001_hardening.sql` (table-rebuild), xác minh `foreign_keys === 0` trước khi chạy, và luôn bật lại + xác minh `foreign_keys === 1` trong `finally`.
   * **Preflight toàn diện**: Kiểm tra cả 8 bảng (`reel_jobs`, `script_versions`, `scene_records`, `scene_attempts`, `audio_assets`, `qc_reports`, `approval_records`, `job_event_logs`) cho toàn bộ `CHECK` constraints và composite FKs **bên trong `BEGIN IMMEDIATE`**; không tự ý xóa/sửa dữ liệu vi phạm.
2. [0001_hardening.sql](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/db/migrations/0001_hardening.sql): Gỡ bỏ `PRAGMA foreign_keys` và `BEGIN`/`COMMIT` khỏi file SQL để `migrate.ts` làm chủ transaction boundary.
3. [phase7a-migration-runner.test.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/tests/phase7a-migration-runner.test.ts): Bộ test trên SQLite file thật.

---

## 2. Kết quả Build & Test thực tế
* `npm.cmd run build` (`tsc --noEmit`, `strict: true`): **PASS (0 lỗi)**.
* `npm.cmd test` (`vitest run`): **20/20 tests PASS** (`3` test files):
  * `tests/phase7a.test.ts`: **8/8 PASS** (`104ms`)
  * `tests/phase7a-migration-runner.test.ts`: **5/5 PASS** (`301ms`) — thành công + idempotent re-run, failure injection giữa chừng rollback toàn bộ, failure khi ghi `_migrations` rollback schema, `foreign_key_check` bắt lỗi trước `COMMIT`, preflight bắt lỗi composite FK không xóa dữ liệu, và `foreign_keys = ON` luôn được khôi phục.
  * `tests/phase7a-hardening.test.ts`: **7/7 PASS** (`354ms`).
