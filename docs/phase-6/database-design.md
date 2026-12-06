# Database Design — Vạn Góc Nhìn AI Reels Factory (Final Unified 14-Table Spec)

> **Hệ quản trị**: SQLite (**Drizzle ORM + Node 24 `node:sqlite`**), Monolith + Local Worker, `PRAGMA foreign_keys = ON`, `WAL`, `busy_timeout = 5000`, `ON DELETE RESTRICT`.
> **Tổng số bảng dự kiến**: **14 bảng** (`9` bảng Phase 7A `VERIFIED` + `5` bảng mở rộng Quality-First `PROPOSED` cho Phase 7C/7D — chưa tạo migration `0004`).

---

## 1. Sơ đồ quan hệ thực thể (ERD — Đủ 14 bảng)

```mermaid
erDiagram
    fanpage_configs ||--o{ reel_jobs : "configures"
    reel_jobs ||--o{ script_versions : "has"
    reel_jobs ||--o{ job_event_logs : "logs"
    reel_jobs ||--o{ provider_usage_records : "tracks_cost"
    reel_jobs ||--o{ asset_records : "owns_job_assets"
    script_versions ||--o{ scene_records : "contains"
    script_versions ||--o{ audio_assets : "voices"
    script_versions ||--o{ video_versions : "renders"
    scene_records ||--o{ scene_attempts : "retries"
    scene_attempts ||--o{ asset_records : "produces"
    audio_assets ||--o{ asset_records : "backs"
    video_versions ||--o{ video_asset_usages : "uses"
    asset_records ||--o{ video_asset_usages : "used_in"
    video_versions ||--o{ qc_reports : "evaluated_by"
    video_versions ||--o{ revision_attempts : "revises"
    qc_reports ||--o{ revision_attempts : "triggers"
    qc_reports ||--o{ approval_records : "reviewed_in"
    video_versions ||--o{ approval_records : "approved_for"
```

---

## 2. 9 Bảng Phase 7A (`VERIFIED`)
1. **`fanpage_configs`**: `id` (PK), `slug` (`UNIQUE`), `brand_name`, `slogan`, `character_reference_path`, `style_profile_json`, `voice_provider`, `voice_id`, `voice_rate`, `layout_config_json`, `music_policy_json`.
2. **`reel_jobs`**: `id` (PK), `fanpage_id` (FK), `idempotency_key` (`UNIQUE(fanpage_id, idempotency_key)`), `config_snapshot_json`, `status`, `current_stage`, `locked_by`, `lease_generation` (`>= 0`), `heartbeat_at`, `retry_count` (`>= 0`), `temp_video_path`, `final_video_path`.
3. **`script_versions`**: `id` (PK), `job_id` (FK), `version` (`UNIQUE(job_id, version)`), `UNIQUE(id, job_id)`, `title`, `narration_vi`, `subtitle_text`, `estimated_duration_s`, `status` (`DRAFT|APPROVED|REJECTED`), `content_json`, `prompt_version`, `provider_name`, `model_version`, `input_hash`.
4. **`scene_records`**: `id` (PK), `job_id`, `script_version_id`, `scene_index` (`UNIQUE(script_version_id, scene_index)`), composite FK `(script_version_id, job_id)`, `animation_mode` (`2D_RIG|AI_I2V`), `status`.
5. **`scene_attempts`**: `id` (PK), `scene_id` (FK), `attempt_number` (`UNIQUE(scene_id, attempt_number)`), `status`, `provider_used`, `input_snapshot_json`, `output_asset_path`, `error_message`.
6. **`audio_assets`**: `id` (PK), `job_id`, `script_version_id`, composite FK `(script_version_id, job_id)`, `type` (`VOICE|MUSIC`), `provider`, `voice_id`, `rate`, `file_path`, `file_checksum`, `duration_s`, `license_metadata_json`.
7. **`qc_reports`** *(nâng cấp `PROPOSED` ở 0004)*: `id` (PK), `job_id`, `script_version_id`, `video_version_id`, composite FK `(video_version_id, job_id, script_version_id)`, `UNIQUE(id, job_id, script_version_id, video_version_id)`, `report_type` (`AUTOMATED_QC|AI_INDEPENDENT_REVIEW|HUMAN_REVIEW`), `rubric_version`, `overall_score` (`0..100`), `tier`, `category_scores_json`, `subcriteria_scores_json`, `critical_failures_json`, `warnings_json`, `evidence_references_json`, `reviewer_provenance_json`, `confidence` (`0..1`), `uncertainty_notes`, `overall_status` (xem mục 4).
8. **`approval_records`** *(nâng cấp `PROPOSED` ở 0004)*: `id` (PK), `job_id`, `script_version_id`, `video_version_id`, `qc_report_id`, composite FKs `(video_version_id, job_id, script_version_id)` & `(qc_report_id, job_id, script_version_id, video_version_id)`, `decision` (`APPROVED|REJECTED`), `approved_by`, `created_at`.
9. **`job_event_logs`**: `id` (PK), `job_id` (FK), `scene_index`, `stage`, `level` (`INFO|WARN|ERROR`), `message`, `created_at`.

---

## 3. 5 Bảng Mở rộng Quality-First (`PROPOSED` cho Phase 7C/7D)
10. **`video_versions`**: `id` (PK), `job_id` (FK), `script_version_id`, composite FK `(script_version_id, job_id)`, `version` (`UNIQUE(job_id, version)`, `> 0`), `UNIQUE(id, job_id, script_version_id)`, `file_path`, `checksum`, `render_config_json`, `status` (`RENDERING|READY|FAILED`), `export_status` (`NOT_EXPORTED|EXPORTING|RELEASED|EXPORT_FAILED`), `export_path`, `export_checksum`, `export_error_message`, `released_at`, `created_at`. *(Giới hạn MVP: chưa lưu lịch sử nhiều lần export cho 1 `video_version`, không ghi đè bản đã `RELEASED`; Phase 7E có thể tách `release_records`).*
11. **`revision_attempts`**: `id` (PK), `job_id` (FK), `script_version_id`, `revision_round` (`UNIQUE(job_id, revision_round)`, `> 0`), `previous_video_version_id`, `previous_review_id`, `result_video_version_id` (`NULLABLE`), `category_scores_before_json`, `category_scores_after_json`, `issues_before_json`, `issues_resolved_json`, `issues_remaining_json`, `issues_introduced_json`, `failure_reason`, `status` (`IMPROVING|STALLED|MAX_ROUNDS_EXCEEDED|RESOLVED|FAILED`), composite FKs `(previous_video_version_id, job_id, script_version_id)`, `(previous_review_id, job_id, script_version_id, previous_video_version_id)`, và `(result_video_version_id, job_id, script_version_id)` (`ON DELETE RESTRICT`).
12. **`provider_usage_records`**: `id` (PK), `job_id` (FK), `provider`, `model`, `operation`, `attempt_number` (`> 0`), `input_hash`, `estimated_cost` (`>= 0`), `actual_cost` (`>= 0`), `cost_status` (`KNOWN|UNKNOWN`), `status`, `created_at`.
13. **`asset_records`**: `id` (PK), `job_id` (`NULLABLE` FK -> `reel_jobs.id`), `scene_attempt_id` (`NULLABLE` FK), `audio_asset_id` (`NULLABLE` FK), `asset_type`, `file_path`, `checksum`, `source_provider`, `source_model`, `input_hash`, `license_status` (`INTERNAL_TEST|PRODUCTION_ELIGIBLE|BLOCKED`), `license_evidence_json`, `created_at`.
    * **Global vs Job Asset `CHECK`**: `((job_id IS NULL AND scene_attempt_id IS NULL AND audio_asset_id IS NULL) OR (job_id IS NOT NULL))`.
14. **`video_asset_usages`**: `id` (PK), `video_version_id` (FK -> `video_versions.id` `ON DELETE RESTRICT`), `asset_id` (FK -> `asset_records.id` `ON DELETE RESTRICT`), `asset_checksum`, `license_evidence_snapshot_json`, `created_at`, `UNIQUE(video_version_id, asset_id)`. *(Thay đổi license của `asset_records` về sau không làm thay đổi snapshot lịch sử của `VideoVersion` cũ).*

---

## 4. QC State Mapping & Approval Transaction Gate
* **`qc_reports.overall_status` theo `report_type`** (không dùng lẫn `AUTOMATED_PASS` với `PASS`):
  * `AUTOMATED_QC`: `AUTOMATED_PASS` | `AUTOMATED_FAIL` | `WARNING` | `MANUAL_REVIEW`
  * `AI_INDEPENDENT_REVIEW`: `PASS` | `NEEDS_IMPROVEMENT` | `HARD_REJECTED` | `PENDING_HUMAN_REVIEW`
  * `HUMAN_REVIEW`: `PASS` | `NEEDS_IMPROVEMENT` | `HARD_REJECTED`
* **`approval_records.decision`**: `APPROVED` | `REJECTED`.
* **Approval Transaction Gate (`BEGIN IMMEDIATE` ở backend)**: Chỉ cho phép `APPROVED` khi `video_versions.status = 'READY'`, có `AUTOMATED_QC` hoàn tất với `overall_status = 'AUTOMATED_PASS'`, không thiếu evidence, không Hard-Fail, mọi `MANUAL_REVIEW` đã hoàn thành, và `ScriptVersion` khớp `VideoVersion`.

---

## 5. Chiến lược Migration `0004` (Khi triển khai Phase 7C/7D)
* **Preflight**: Phân loại `qc_reports` & `approval_records` cũ — bản ghi có đủ `video_version` hợp lệ được backfill; bản ghi cũ không có `video_version` được bảo toàn sang bảng lịch sử `legacy_qc_reports` / `legacy_approval_records` (không tạo `VideoVersion` giả, không âm thầm xóa).
* **Atomicity**: `PRAGMA foreign_keys = OFF` (ngoài transaction) -> `BEGIN IMMEDIATE` -> tạo 5 bảng mới & table-rebuild `qc_reports`/`approval_records` -> `PRAGMA foreign_key_check` trước `COMMIT` -> ghi `_migrations` trong cùng transaction -> `ROLLBACK` khi lỗi -> `PRAGMA foreign_keys = ON` trong `finally`.

---

## 8. Final Database Hardening (14 Bảng chính + 1 Bảng Archive = 15 Bảng)

### 8.1. Tổng số bảng & Archive
* **14 bảng vận hành chính** (9 bảng Phase 7A + 5 bảng Quality-First) + **1 bảng archive `legacy_migration_archives`** (`id`, `source_table`, `record_id`, `payload_json`, `archived_at`) để bảo toàn `qc_reports`/`approval_records` cũ không thể backfill `video_version_id` (không tạo `VideoVersion` giả).

### 8.2. Hardening `asset_records` & `video_asset_usages`
* **`asset_records` CHECK**:
  * `GLOBAL_ASSET`: `job_id IS NULL AND scene_attempt_id IS NULL AND audio_asset_id IS NULL`
  * `SCENE_ASSET`: `job_id IS NOT NULL AND scene_attempt_id IS NOT NULL AND audio_asset_id IS NULL`
  * `AUDIO_ASSET`: `job_id IS NOT NULL AND audio_asset_id IS NOT NULL AND scene_attempt_id IS NULL`
  * `OTHER_JOB_ASSET`: `job_id IS NOT NULL AND scene_attempt_id IS NULL AND audio_asset_id IS NULL`
* **Ownership**: Backend transaction xác minh `asset_records.job_id` trùng với `scene_records.job_id` / `audio_assets.job_id`.
* **`video_asset_usages`**: Bổ sung `license_status_snapshot` (`INTERNAL_TEST|PRODUCTION_ELIGIBLE|BLOCKED`); backend transaction xác minh `asset_checksum === asset_records.checksum` và (`asset.job_id IS NULL` hoặc `asset.job_id === video_version.job_id`).

### 8.3. Hardening `revision_attempts` & `video_versions` Export
* **`revision_attempts`**: Bổ sung composite FK `(script_version_id, job_id) -> script_versions(id, job_id)`. Revision chỉ bắt đầu khi đã có `previous_video_version_id` (`NOT NULL`) và `previous_review_id` (`NOT NULL`); `result_video_version_id` là `NULLABLE` khi revision thất bại.
* **`video_versions` Export CHECK**:
  * `(export_status != 'RELEASED' OR (export_path IS NOT NULL AND export_checksum IS NOT NULL AND released_at IS NOT NULL))`
  * `(export_status != 'EXPORT_FAILED' OR export_error_message IS NOT NULL)`
  * Không ghi đè bản đã `RELEASED`; Job chỉ chuyển `RELEASED` khi `VideoVersion` đã `APPROVED` + `PRODUCTION_ELIGIBLE` + `export_status = 'RELEASED'`.
