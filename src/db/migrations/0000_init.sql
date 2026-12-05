CREATE TABLE IF NOT EXISTS fanpage_configs (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL,
  brand_name TEXT NOT NULL,
  slogan TEXT NOT NULL,
  character_reference_path TEXT NOT NULL,
  style_profile_json TEXT NOT NULL,
  voice_provider TEXT NOT NULL,
  voice_id TEXT NOT NULL,
  voice_rate TEXT NOT NULL,
  layout_config_json TEXT NOT NULL,
  music_policy_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fanpage_slug ON fanpage_configs (slug);

CREATE TABLE IF NOT EXISTS reel_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  fanpage_id TEXT NOT NULL REFERENCES fanpage_configs(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL,
  topic TEXT NOT NULL,
  reference_material TEXT,
  config_snapshot_json TEXT NOT NULL,
  status TEXT NOT NULL,
  current_stage TEXT NOT NULL,
  locked_by TEXT,
  heartbeat_at TEXT,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  temp_video_path TEXT,
  final_video_path TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_job_fanpage_idempotency ON reel_jobs (fanpage_id, idempotency_key);
CREATE INDEX IF NOT EXISTS idx_job_status ON reel_jobs (status);

CREATE TABLE IF NOT EXISTS script_versions (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  narration_vi TEXT NOT NULL,
  subtitle_text TEXT NOT NULL,
  estimated_duration_s REAL NOT NULL,
  is_approved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_script_job_version ON script_versions (job_id, version);

CREATE TABLE IF NOT EXISTS scene_records (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  script_version_id TEXT NOT NULL REFERENCES script_versions(id) ON DELETE RESTRICT,
  scene_index INTEGER NOT NULL,
  narration_segment TEXT NOT NULL,
  duration_s REAL NOT NULL,
  animation_mode TEXT NOT NULL,
  image_prompt TEXT NOT NULL,
  rig_keyframes_json TEXT,
  image_asset_path TEXT,
  clip_asset_path TEXT,
  provider_used TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_scene_script_index ON scene_records (script_version_id, scene_index);

CREATE TABLE IF NOT EXISTS scene_attempts (
  id TEXT PRIMARY KEY NOT NULL,
  scene_id TEXT NOT NULL REFERENCES scene_records(id) ON DELETE RESTRICT,
  attempt_number INTEGER NOT NULL,
  status TEXT NOT NULL,
  provider_used TEXT NOT NULL,
  input_snapshot_json TEXT NOT NULL,
  output_asset_path TEXT,
  error_message TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_attempt_scene_num ON scene_attempts (scene_id, attempt_number);

CREATE TABLE IF NOT EXISTS audio_assets (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  script_version_id TEXT NOT NULL REFERENCES script_versions(id) ON DELETE RESTRICT,
  type TEXT NOT NULL,
  provider TEXT NOT NULL,
  voice_id TEXT,
  rate TEXT,
  file_path TEXT NOT NULL,
  file_checksum TEXT NOT NULL,
  duration_s REAL NOT NULL,
  license_metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audio_script_type ON audio_assets (script_version_id, type);

CREATE TABLE IF NOT EXISTS qc_reports (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  script_version_id TEXT NOT NULL REFERENCES script_versions(id) ON DELETE RESTRICT,
  video_id TEXT NOT NULL,
  qc_version TEXT NOT NULL,
  overall_status TEXT NOT NULL,
  checks_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qc_job_script ON qc_reports (job_id, script_version_id);

CREATE TABLE IF NOT EXISTS approval_records (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  script_version_id TEXT NOT NULL REFERENCES script_versions(id) ON DELETE RESTRICT,
  qc_report_id TEXT NOT NULL REFERENCES qc_reports(id) ON DELETE RESTRICT,
  video_version TEXT NOT NULL,
  approved_by TEXT NOT NULL,
  decision TEXT NOT NULL,
  rejected_scenes_json TEXT,
  reviewer_note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_approval_job_script ON approval_records (job_id, script_version_id);

CREATE TABLE IF NOT EXISTS job_event_logs (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  scene_index INTEGER,
  stage TEXT NOT NULL,
  level TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_event_job_time ON job_event_logs (job_id, created_at);
