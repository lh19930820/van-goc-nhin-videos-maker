# Database Design — Vạn Góc Nhìn AI Reels Factory (Phase 6 — MVP)

> **Hệ quản trị**: SQLite (ORM: Prisma hoặc Drizzle, TypeScript `strict: true`, lưu file trên Local Filesystem).
> **Quy ước**: Mọi timestamp lưu chuẩn UTC ISO-8601 (`created_at`, `updated_at`). Hành vi xóa mặc định `ON DELETE RESTRICT` để bảo toàn lịch sử kiểm toán và provenance.

---

## 1. Sơ đồ quan hệ thực thể (ERD)

```mermaid
erDiagram
    fanpage_configs ||--o{ reel_jobs : "configures"
    reel_jobs ||--o{ script_versions : "has"
    reel_jobs ||--o{ job_event_logs : "logs"
    script_versions ||--o{ scene_records : "contains"
    script_versions ||--o{ audio_assets : "voices"
    script_versions ||--o{ qc_reports : "evaluated_by"
    scene_records ||--o{ scene_attempts : "retries"
    qc_reports ||--o{ approval_records : "reviewed_in"
    script_versions ||--o{ approval_records : "approved_for"
    reel_jobs ||--o{ approval_records : "has"
```

---

## 2. Đặc tả chi tiết 9 bảng MVP

| Bảng | Cột chính & Khóa ngoại | Unique / Indexes | Ghi chú nghiệp vụ |
|---|---|---|---|
| **`fanpage_configs`** | `id` (PK), `slug`, `brand_name`, `slogan`, `character_reference_path`, `style_profile_json`, `voice_provider`, `voice_id`, `voice_rate`, `layout_config_json`, `music_policy_json`, `created_at`, `updated_at` | `UNIQUE(slug)` | Cấu hình gốc cho từng fanpage |
| **`reel_jobs`** | `id` (PK), `fanpage_id` (FK -> `fanpage_configs.id`), `idempotency_key`, `topic`, `reference_material`, `config_snapshot_json`, `status`, `current_stage`, `error_message`, `retry_count`, `temp_video_path`, `final_video_path`, `created_at`, `updated_at` | `UNIQUE(fanpage_id, idempotency_key)`, `INDEX(status)` | `config_snapshot_json` khóa cấu hình tại thời điểm tạo Job |
| **`script_versions`** | `id` (PK), `job_id` (FK -> `reel_jobs.id`), `version`, `title`, `narration_vi`, `subtitle_text`, `estimated_duration_s`, `is_approved`, `created_at` | `UNIQUE(job_id, version)` | Mỗi lần sửa kịch bản tạo version mới |
| **`scene_records`** | `id` (PK), `job_id` (FK), `script_version_id` (FK -> `script_versions.id`), `scene_index`, `narration_segment`, `duration_s`, `animation_mode`, `image_prompt`, `rig_keyframes_json`, `image_asset_path`, `clip_asset_path`, `provider_used`, `status`, `created_at`, `updated_at` | `UNIQUE(script_version_id, scene_index)` | Gắn chặt với 1 `script_version_id`, không ghi đè scene của version cũ |
| **`scene_attempts`** | `id` (PK), `scene_id` (FK -> `scene_records.id`), `attempt_number`, `status`, `provider_used`, `input_snapshot_json`, `output_asset_path`, `error_message`, `started_at`, `completed_at`, `created_at` | `UNIQUE(scene_id, attempt_number)` | Mỗi lần retry tạo attempt mới, giữ nguyên lịch sử |
| **`audio_assets`** | `id` (PK), `job_id` (FK), `script_version_id` (FK -> `script_versions.id`), `type` (`VOICE` \| `MUSIC`), `provider`, `voice_id`, `rate`, `file_path`, `file_checksum`, `duration_s`, `license_metadata_json`, `created_at` | `INDEX(script_version_id, type)` | Lưu đầy đủ provenance & checksum |
| **`qc_reports`** | `id` (PK), `job_id` (FK), `script_version_id` (FK -> `script_versions.id`), `video_id`, `qc_version`, `overall_status` (`APPROVED` \| `REJECTED` \| `PENDING_REVIEW`), `checks_json`, `created_at` | `INDEX(job_id, script_version_id)` | Đồng bộ 4 trạng thái check (`AUTOMATED_PASS`, `AUTOMATED_FAIL`, `WARNING`, `MANUAL_REVIEW`) |
| **`approval_records`** | `id` (PK), `job_id` (FK), `script_version_id` (FK), `qc_report_id` (FK -> `qc_reports.id`), `video_version`, `approved_by`, `decision` (`APPROVED` \| `REJECTED`), `rejected_scenes_json`, `reviewer_note`, `created_at` | `INDEX(job_id, script_version_id)` | Gắn chặt với Script Version, QC Report và Video Version cụ thể |
| **`job_event_logs`** | `id` (PK), `job_id` (FK), `scene_index` (nullable), `stage`, `level`, `message`, `created_at` | `INDEX(job_id, created_at)` | Nhật ký sự kiện bất biến |
