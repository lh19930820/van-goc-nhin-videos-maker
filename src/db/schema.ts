import { sqliteTable, text, integer, real, uniqueIndex, index } from 'drizzle-orm/sqlite-core';

export const fanpageConfigs = sqliteTable(
  'fanpage_configs',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    brandName: text('brand_name').notNull(),
    slogan: text('slogan').notNull(),
    characterReferencePath: text('character_reference_path').notNull(),
    styleProfileJson: text('style_profile_json').notNull(),
    voiceProvider: text('voice_provider').notNull(),
    voiceId: text('voice_id').notNull(),
    voiceRate: text('voice_rate').notNull(),
    layoutConfigJson: text('layout_config_json').notNull(),
    musicPolicyJson: text('music_policy_json').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [uniqueIndex('uq_fanpage_slug').on(t.slug)]
);

export const reelJobs = sqliteTable(
  'reel_jobs',
  {
    id: text('id').primaryKey(),
    fanpageId: text('fanpage_id')
      .notNull()
      .references(() => fanpageConfigs.id, { onDelete: 'restrict' }),
    idempotencyKey: text('idempotency_key').notNull(),
    topic: text('topic').notNull(),
    referenceMaterial: text('reference_material'),
    configSnapshotJson: text('config_snapshot_json').notNull(),
    status: text('status').notNull(),
    currentStage: text('current_stage').notNull(),
    lockedBy: text('locked_by'),
    heartbeatAt: text('heartbeat_at'),
    errorMessage: text('error_message'),
    retryCount: integer('retry_count').notNull().default(0),
    tempVideoPath: text('temp_video_path'),
    finalVideoPath: text('final_video_path'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [
    uniqueIndex('uq_job_fanpage_idempotency').on(t.fanpageId, t.idempotencyKey),
    index('idx_job_status').on(t.status)
  ]
);

export const scriptVersions = sqliteTable(
  'script_versions',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => reelJobs.id, { onDelete: 'restrict' }),
    version: integer('version').notNull(),
    title: text('title').notNull(),
    narrationVi: text('narration_vi').notNull(),
    subtitleText: text('subtitle_text').notNull(),
    estimatedDurationS: real('estimated_duration_s').notNull(),
    isApproved: integer('is_approved', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull()
  },
  (t) => [uniqueIndex('uq_script_job_version').on(t.jobId, t.version)]
);

export const sceneRecords = sqliteTable(
  'scene_records',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => reelJobs.id, { onDelete: 'restrict' }),
    scriptVersionId: text('script_version_id')
      .notNull()
      .references(() => scriptVersions.id, { onDelete: 'restrict' }),
    sceneIndex: integer('scene_index').notNull(),
    narrationSegment: text('narration_segment').notNull(),
    durationS: real('duration_s').notNull(),
    animationMode: text('animation_mode').notNull(),
    imagePrompt: text('image_prompt').notNull(),
    rigKeyframesJson: text('rig_keyframes_json'),
    imageAssetPath: text('image_asset_path'),
    clipAssetPath: text('clip_asset_path'),
    providerUsed: text('provider_used'),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [uniqueIndex('uq_scene_script_index').on(t.scriptVersionId, t.sceneIndex)]
);

export const sceneAttempts = sqliteTable(
  'scene_attempts',
  {
    id: text('id').primaryKey(),
    sceneId: text('scene_id')
      .notNull()
      .references(() => sceneRecords.id, { onDelete: 'restrict' }),
    attemptNumber: integer('attempt_number').notNull(),
    status: text('status').notNull(),
    providerUsed: text('provider_used').notNull(),
    inputSnapshotJson: text('input_snapshot_json').notNull(),
    outputAssetPath: text('output_asset_path'),
    errorMessage: text('error_message'),
    startedAt: text('started_at').notNull(),
    completedAt: text('completed_at'),
    createdAt: text('created_at').notNull()
  },
  (t) => [uniqueIndex('uq_attempt_scene_num').on(t.sceneId, t.attemptNumber)]
);

export const audioAssets = sqliteTable(
  'audio_assets',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => reelJobs.id, { onDelete: 'restrict' }),
    scriptVersionId: text('script_version_id')
      .notNull()
      .references(() => scriptVersions.id, { onDelete: 'restrict' }),
    type: text('type').notNull(),
    provider: text('provider').notNull(),
    voiceId: text('voice_id'),
    rate: text('rate'),
    filePath: text('file_path').notNull(),
    fileChecksum: text('file_checksum').notNull(),
    durationS: real('duration_s').notNull(),
    licenseMetadataJson: text('license_metadata_json').notNull(),
    createdAt: text('created_at').notNull()
  },
  (t) => [index('idx_audio_script_type').on(t.scriptVersionId, t.type)]
);

export const qcReports = sqliteTable(
  'qc_reports',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => reelJobs.id, { onDelete: 'restrict' }),
    scriptVersionId: text('script_version_id')
      .notNull()
      .references(() => scriptVersions.id, { onDelete: 'restrict' }),
    videoId: text('video_id').notNull(),
    qcVersion: text('qc_version').notNull(),
    overallStatus: text('overall_status').notNull(),
    checksJson: text('checks_json').notNull(),
    createdAt: text('created_at').notNull()
  },
  (t) => [index('idx_qc_job_script').on(t.jobId, t.scriptVersionId)]
);

export const approvalRecords = sqliteTable(
  'approval_records',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => reelJobs.id, { onDelete: 'restrict' }),
    scriptVersionId: text('script_version_id')
      .notNull()
      .references(() => scriptVersions.id, { onDelete: 'restrict' }),
    qcReportId: text('qc_report_id')
      .notNull()
      .references(() => qcReports.id, { onDelete: 'restrict' }),
    videoVersion: text('video_version').notNull(),
    approvedBy: text('approved_by').notNull(),
    decision: text('decision').notNull(),
    rejectedScenesJson: text('rejected_scenes_json'),
    reviewerNote: text('reviewer_note'),
    createdAt: text('created_at').notNull()
  },
  (t) => [index('idx_approval_job_script').on(t.jobId, t.scriptVersionId)]
);

export const jobEventLogs = sqliteTable(
  'job_event_logs',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => reelJobs.id, { onDelete: 'restrict' }),
    sceneIndex: integer('scene_index'),
    stage: text('stage').notNull(),
    level: text('level').notNull(),
    message: text('message').notNull(),
    createdAt: text('created_at').notNull()
  },
  (t) => [index('idx_event_job_time').on(t.jobId, t.createdAt)]
);
