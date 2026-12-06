CREATE TABLE IF NOT EXISTS video_versions (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  script_version_id TEXT NOT NULL REFERENCES script_versions(id) ON DELETE RESTRICT,
  storyboard_version_id TEXT NOT NULL,
  assembly_version INTEGER NOT NULL CHECK (assembly_version > 0),
  timeline_json TEXT NOT NULL,
  output_path TEXT NOT NULL,
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  fps REAL NOT NULL CHECK (fps > 0),
  codec TEXT NOT NULL,
  pixel_format TEXT NOT NULL,
  duration_s REAL NOT NULL CHECK (duration_s > 0),
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0),
  checksum_sha256 TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  audio_status TEXT NOT NULL CHECK (audio_status IN ('NOT_INTEGRATED', 'INTEGRATED')),
  export_status TEXT NOT NULL CHECK (export_status IN ('DRAFT', 'VALIDATED', 'FAILED', 'RELEASED')),
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_video_version_job_assembly
  ON video_versions(job_id, assembly_version);

CREATE INDEX IF NOT EXISTS idx_video_versions_input_hash
  ON video_versions(job_id, input_hash);
