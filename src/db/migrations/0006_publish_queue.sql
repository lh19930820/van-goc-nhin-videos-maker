CREATE TABLE IF NOT EXISTS publish_queue (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL REFERENCES reel_jobs(id) ON DELETE RESTRICT,
  video_version_id TEXT NOT NULL UNIQUE REFERENCES video_versions(id) ON DELETE RESTRICT,
  caption TEXT NOT NULL,
  cover_path TEXT,
  scheduled_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  status TEXT NOT NULL CHECK(status IN ('pending','uploading','publishing','published','failed','cancelled')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  r2_object_key TEXT,
  r2_public_url TEXT,
  facebook_page_id TEXT,
  facebook_video_id TEXT,
  facebook_post_id TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_publish_queue_status_sched ON publish_queue(status, scheduled_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_publish_queue_active_slot
  ON publish_queue(scheduled_at)
  WHERE status IN ('pending','uploading','publishing','published');
