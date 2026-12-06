CREATE TABLE reel_jobs_new (
  id TEXT PRIMARY KEY NOT NULL,
  fanpage_id TEXT NOT NULL REFERENCES fanpage_configs(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL,
  topic TEXT NOT NULL,
  reference_material TEXT,
  config_snapshot_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','RUNNING','QC_RUNNING','PENDING_APPROVAL','APPROVED','REJECTED','FAILED','CANCELLED')),
  current_stage TEXT NOT NULL,
  locked_by TEXT,
  heartbeat_at TEXT,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  temp_video_path TEXT,
  final_video_path TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO reel_jobs_new SELECT * FROM reel_jobs;
DROP TABLE reel_jobs;
ALTER TABLE reel_jobs_new RENAME TO reel_jobs;
CREATE UNIQUE INDEX uq_job_fanpage_idempotency ON reel_jobs (fanpage_id, idempotency_key);
CREATE INDEX idx_job_status ON reel_jobs (status);

CREATE TABLE script_versions_new (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL CHECK (version > 0),
  title TEXT NOT NULL,
  narration_vi TEXT NOT NULL,
  subtitle_text TEXT NOT NULL,
  estimated_duration_s REAL NOT NULL CHECK (estimated_duration_s > 0),
  is_approved INTEGER NOT NULL DEFAULT 0 CHECK (is_approved IN (0, 1)),
  created_at TEXT NOT NULL
);
INSERT INTO script_versions_new SELECT * FROM script_versions;
DROP TABLE script_versions;
ALTER TABLE script_versions_new RENAME TO script_versions;
CREATE UNIQUE INDEX uq_script_job_version ON script_versions (job_id, version);
CREATE UNIQUE INDEX uq_script_id_job ON script_versions (id, job_id);

CREATE TABLE scene_records_new (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  script_version_id TEXT NOT NULL,
  scene_index INTEGER NOT NULL CHECK (scene_index >= 0),
  narration_segment TEXT NOT NULL,
  duration_s REAL NOT NULL CHECK (duration_s > 0),
  animation_mode TEXT NOT NULL CHECK (animation_mode IN ('2D_RIG','AI_I2V')),
  image_prompt TEXT NOT NULL,
  rig_keyframes_json TEXT,
  image_asset_path TEXT,
  clip_asset_path TEXT,
  provider_used TEXT,
  status TEXT NOT NULL CHECK (status IN ('PENDING','RUNNING','COMPLETED','FAILED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (script_version_id, job_id) REFERENCES script_versions(id, job_id) ON DELETE RESTRICT
);
INSERT INTO scene_records_new SELECT * FROM scene_records;
DROP TABLE scene_records;
ALTER TABLE scene_records_new RENAME TO scene_records;
CREATE UNIQUE INDEX uq_scene_script_index ON scene_records (script_version_id, scene_index);

CREATE TABLE scene_attempts_new (
  id TEXT PRIMARY KEY NOT NULL,
  scene_id TEXT NOT NULL REFERENCES scene_records(id) ON DELETE RESTRICT,
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  status TEXT NOT NULL CHECK (status IN ('PENDING','RUNNING','COMPLETED','FAILED')),
  provider_used TEXT NOT NULL,
  input_snapshot_json TEXT NOT NULL,
  output_asset_path TEXT,
  error_message TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  created_at TEXT NOT NULL
);
INSERT INTO scene_attempts_new SELECT * FROM scene_attempts;
DROP TABLE scene_attempts;
ALTER TABLE scene_attempts_new RENAME TO scene_attempts;
CREATE UNIQUE INDEX uq_attempt_scene_num ON scene_attempts (scene_id, attempt_number);

CREATE TABLE audio_assets_new (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  script_version_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('VOICE','MUSIC')),
  provider TEXT NOT NULL,
  voice_id TEXT,
  rate TEXT,
  file_path TEXT NOT NULL,
  file_checksum TEXT NOT NULL,
  duration_s REAL NOT NULL CHECK (duration_s > 0),
  license_metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (script_version_id, job_id) REFERENCES script_versions(id, job_id) ON DELETE RESTRICT
);
INSERT INTO audio_assets_new SELECT * FROM audio_assets;
DROP TABLE audio_assets;
ALTER TABLE audio_assets_new RENAME TO audio_assets;
CREATE INDEX idx_audio_script_type ON audio_assets (script_version_id, type);

CREATE TABLE qc_reports_new (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  script_version_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  qc_version TEXT NOT NULL,
  overall_status TEXT NOT NULL CHECK (overall_status IN ('APPROVED','REJECTED','PENDING_REVIEW')),
  checks_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (script_version_id, job_id) REFERENCES script_versions(id, job_id) ON DELETE RESTRICT
);
INSERT INTO qc_reports_new SELECT * FROM qc_reports;
DROP TABLE qc_reports;
ALTER TABLE qc_reports_new RENAME TO qc_reports;
CREATE INDEX idx_qc_job_script ON qc_reports (job_id, script_version_id);
CREATE UNIQUE INDEX uq_qc_id_job_script_video ON qc_reports (id, job_id, script_version_id, video_id);

CREATE TABLE approval_records_new (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  script_version_id TEXT NOT NULL,
  qc_report_id TEXT NOT NULL,
  video_version TEXT NOT NULL,
  approved_by TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('APPROVED','REJECTED')),
  rejected_scenes_json TEXT,
  reviewer_note TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (script_version_id, job_id) REFERENCES script_versions(id, job_id) ON DELETE RESTRICT,
  FOREIGN KEY (qc_report_id, job_id, script_version_id, video_version) REFERENCES qc_reports(id, job_id, script_version_id, video_id) ON DELETE RESTRICT
);
INSERT INTO approval_records_new SELECT * FROM approval_records;
DROP TABLE approval_records;
ALTER TABLE approval_records_new RENAME TO approval_records;
CREATE INDEX idx_approval_job_script ON approval_records (job_id, script_version_id);

CREATE TABLE job_event_logs_new (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  scene_index INTEGER CHECK (scene_index IS NULL OR scene_index >= 0),
  stage TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('INFO','WARN','ERROR')),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
INSERT INTO job_event_logs_new SELECT * FROM job_event_logs;
DROP TABLE job_event_logs;
ALTER TABLE job_event_logs_new RENAME TO job_event_logs;
CREATE INDEX idx_event_job_time ON job_event_logs (job_id, created_at);
