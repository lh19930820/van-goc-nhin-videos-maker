CREATE TABLE IF NOT EXISTS human_review_records (
  id TEXT PRIMARY KEY NOT NULL,
  video_version_id TEXT NOT NULL REFERENCES video_versions(id) ON DELETE RESTRICT,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  qc_report_id TEXT NOT NULL REFERENCES qc_reports(id) ON DELETE RESTRICT,
  review_status TEXT NOT NULL CHECK (review_status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'REGENERATION_REQUESTED')),
  reviewer_id TEXT,
  reviewed_at TEXT,
  rejection_reason TEXT,
  regeneration_feedback TEXT,
  target_regeneration_stage TEXT,
  idempotency_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_human_review_video_version
  ON human_review_records(video_version_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_human_review_idempotency
  ON human_review_records(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_human_review_job
  ON human_review_records(job_id, created_at);
