# Phase 7A — Final Review Report

> **Kết luận**: **`PASS`** — Toàn bộ tiêu chí bắt buộc của Phase 7A & Hardening đã được kiểm chứng thực tế. Dừng lại chờ người dùng review và xác nhận trước khi sang Phase 7B.

---

## 1. VERIFIED BY CODE
* `0001_hardening.sql` (table-rebuild giữ nguyên dữ liệu cũ, `CHECK` constraints khớp `src/domain/schemas.ts`, composite `UNIQUE` và composite `FOREIGN KEY`) và `0002_fencing.sql` (`lease_generation`).
* `src/db/migrate.ts`: Preflight check dữ liệu cũ trước khi rebuild; bật/tắt và xác minh `PRAGMA foreign_keys` ngoài transaction; `ROLLBACK` khi lỗi; `PRAGMA foreign_key_check` sau migration.
* `src/services/job-service.ts`:
  * `createReelJob`: Gộp idempotency check, fanpage lookup, snapshot, insert và `logJobEvent` vào cùng `BEGIN IMMEDIATE ... COMMIT`; bắt lỗi `errcode === 2067` (`SQLITE_CONSTRAINT_UNIQUE`).
  * `claimNextJob`, `heartbeatJob`, `updateJobStageWithLease`: Dùng `lease_generation` fencing token chống worker cũ ghi đè sau stale recovery.
  * `retryScene` và `cancelJob`: Chạy nguyên tử trong `BEGIN IMMEDIATE ... COMMIT` với conditional update.

---

## 2. VERIFIED BY REAL TEST (`npm.cmd run build` + `npm.cmd test`)
* `npm.cmd run build` (`tsc --noEmit`, `strict: true`): **PASS (0 lỗi)**.
* `npm.cmd test` (`vitest run` — dùng SQLite thật, không mock DB): **15/15 tests PASS**:
  * `tests/phase7a.test.ts`: **8/8 PASS** (`117ms`) — Migrations 9 bảng, Zod validation, State transitions, Idempotency & `inputHash`, Atomic claiming, Heartbeat & Stale recovery, Scene retry metadata & Invalidation, Config snapshot & Event logs.
  * `tests/phase7a-hardening.test.ts`: **7/7 PASS** (`246ms`) — CHECK constraints, Composite FK (`scene_records` & `approval_records`), Migration `0001`+`0002` bảo toàn dữ liệu cũ & `foreign_key_check` = 0 & `busy_timeout = 5000`, Concurrent `createReelJob`, Lease generation fencing (`worker-A` stale bị chặn, `worker-B` tiếp tục), và Preflight chặn dữ liệu vi phạm mà không xóa dữ liệu.

---

## 3. NOT VERIFIED
* Chưa kiểm thử multi-process OS-level (`2` tiến trình Node riêng biệt cùng ghi vào 1 file SQLite WAL cùng lúc) — mới kiểm thử trong cùng 1 tiến trình Node với nhiều worker IDs và file DB thật.
* Chưa tích hợp TTS, LLM, ImageGen, FFmpeg hay Dashboard (thuộc Phase 7B–7D).

---

## 4. KNOWN LIMITATIONS
* `better-sqlite3` không có prebuilt binary cho Node 24 trên Windows nên hệ thống dùng `node:sqlite` tích hợp sẵn của Node 24 qua Drizzle wrapper trong `src/db/client.ts`.
