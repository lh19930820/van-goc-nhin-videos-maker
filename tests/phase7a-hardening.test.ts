import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { JobService } from '../src/services/job-service.js';

describe('Phase 7A — Database Hardening', () => {
  let ctx: ReturnType<typeof createDatabase>;
  let service: JobService;

  beforeEach(() => {
    ctx = createDatabase(':memory:');
    runMigrations(ctx.sqlite);
    service = new JobService(ctx.db, ctx.sqlite);
  });

  afterEach(() => {
    ctx.sqlite.close();
  });

  function seedBase() {
    const fp = service.createFanpageConfig({
      slug: 'vgn-hardening',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      characterReferencePath: 'assets/characters/official/reference/official-character-reference.jpg',
      styleProfile: { theme: 'dark-amber' },
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-NamMinhNeural',
      voiceRate: '0%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: { requireCommercialLicense: true }
    });
    const { job } = service.createReelJob({
      fanpageId: fp.id,
      idempotencyKey: 'hardening-job-1',
      topic: 'Chủ đề kiểm thử'
    });
    const now = new Date().toISOString();
    ctx.sqlite
      .prepare(
        `INSERT INTO script_versions (id, job_id, version, title, narration_vi, subtitle_text, estimated_duration_s, is_approved, created_at)
         VALUES (?, ?, 1, 'Tiêu đề', 'Lời đọc', 'Phụ đề', 24, 1, ?)`
      )
      .run('sv-1', job.id, now);
    return { fp, job, now };
  }

  it('1. CHECK constraints reject invalid numbers, booleans, and enums', () => {
    const { job, now } = seedBase();

    expect(() =>
      ctx.sqlite
        .prepare(
          `INSERT INTO reel_jobs (id, fanpage_id, idempotency_key, topic, config_snapshot_json, status, current_stage, retry_count, created_at, updated_at)
           VALUES ('j-bad', ?, 'k-bad', 't', '{}', 'INVALID_STATUS', 'STAGE', 0, ?, ?)`
        )
        .run(job.fanpageId, now, now)
    ).toThrow(/CHECK constraint failed/);

    expect(() =>
      ctx.sqlite
        .prepare(
          `INSERT INTO scene_records (id, job_id, script_version_id, scene_index, narration_segment, duration_s, animation_mode, image_prompt, status, created_at, updated_at)
           VALUES ('sc-bad', ?, 'sv-1', -1, 'seg', 4, '2D_RIG', 'p', 'PENDING', ?, ?)`
        )
        .run(job.id, now, now)
    ).toThrow(/CHECK constraint failed/);
  });

  it('2. Composite FK rejects scene_records with mismatched job_id vs script_versions.job_id', () => {
    const { fp, now } = seedBase();
    const { job: job2 } = service.createReelJob({
      fanpageId: fp.id,
      idempotencyKey: 'hardening-job-2',
      topic: 'Chủ đề 2'
    });

    expect(() =>
      ctx.sqlite
        .prepare(
          `INSERT INTO scene_records (id, job_id, script_version_id, scene_index, narration_segment, duration_s, animation_mode, image_prompt, status, created_at, updated_at)
           VALUES ('sc-cross', ?, 'sv-1', 0, 'seg', 4, '2D_RIG', 'p', 'PENDING', ?, ?)`
        )
        .run(job2.id, now, now)
    ).toThrow(/FOREIGN KEY constraint failed/);
  });

  it('3. Composite FK rejects approval_records referencing wrong QC report or video_version', () => {
    const { job, now } = seedBase();
    ctx.sqlite
      .prepare(
        `INSERT INTO qc_reports (id, job_id, script_version_id, video_id, qc_version, overall_status, checks_json, created_at)
         VALUES ('qc-1', ?, 'sv-1', 'vid-v1', 'qc-v1.0', 'APPROVED', '[]', ?)`
      )
      .run(job.id, now);

    expect(() =>
      ctx.sqlite
        .prepare(
          `INSERT INTO approval_records (id, job_id, script_version_id, qc_report_id, video_version, approved_by, decision, created_at)
           VALUES ('ap-bad', ?, 'sv-1', 'qc-1', 'vid-v2-wrong', 'admin', 'APPROVED', ?)`
        )
        .run(job.id, now)
    ).toThrow(/FOREIGN KEY constraint failed/);

    expect(() =>
      ctx.sqlite
        .prepare(
          `INSERT INTO approval_records (id, job_id, script_version_id, qc_report_id, video_version, approved_by, decision, created_at)
           VALUES ('ap-ok', ?, 'sv-1', 'qc-1', 'vid-v1', 'admin', 'APPROVED', ?)`
        )
        .run(job.id, now)
    ).not.toThrow();
  });

  it('4 & 5 & 8. Migration 0001 preserves existing data, passes foreign_key_check, and sets busy_timeout=5000', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vgn-mig-'));
    try {
      const dbPath = join(dir, 'test.db');
      const dbCtx = createDatabase(dbPath);
      const sql0 = readFileSync(resolve('src/db/migrations/0000_init.sql'), 'utf8');
      dbCtx.sqlite.exec(sql0);

      const now = new Date().toISOString();
      dbCtx.sqlite
        .prepare(
          `INSERT INTO fanpage_configs (id, slug, brand_name, slogan, character_reference_path, style_profile_json, voice_provider, voice_id, voice_rate, layout_config_json, music_policy_json, created_at, updated_at)
           VALUES ('fp-mig', 'mig-fp', 'VGN', 'Slogan', 'ref.jpg', '{}', 'edge-tts', 'vi-VN-NamMinhNeural', '0%', '{}', '{}', ?, ?)`
        )
        .run(now, now);
      dbCtx.sqlite
        .prepare(
          `INSERT INTO reel_jobs (id, fanpage_id, idempotency_key, topic, config_snapshot_json, status, current_stage, retry_count, created_at, updated_at)
           VALUES ('job-mig-1', 'fp-mig', 'mig-idem-1', 'Preserved Topic', '{}', 'PENDING', 'TOPIC_INPUT', 0, ?, ?)`
        )
        .run(now, now);

      runMigrations(dbCtx.sqlite);

      const row = dbCtx.sqlite.prepare("SELECT topic, lease_generation FROM reel_jobs WHERE id = 'job-mig-1'").get() as {
        topic: string;
        lease_generation: number;
      };
      expect(row.topic).toBe('Preserved Topic');
      expect(row.lease_generation).toBe(0);

      const fk = dbCtx.sqlite.prepare('PRAGMA foreign_key_check').all();
      expect(fk).toHaveLength(0);

      const timeoutRow = dbCtx.sqlite.prepare('PRAGMA busy_timeout').get() as { timeout: number };
      expect(timeoutRow.timeout).toBe(5000);

      dbCtx.sqlite.close();
    } finally {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // ignore Windows temp file lock
      }
    }
  });

  it('6. Two concurrent createReelJob calls with same idempotencyKey return same job ID', async () => {
    const { fp } = seedBase();
    const [r1, r2] = await Promise.all([
      Promise.resolve().then(() =>
        service.createReelJob({ fanpageId: fp.id, idempotencyKey: 'concurrent-key', topic: 'Concurrent' })
      ),
      Promise.resolve().then(() =>
        service.createReelJob({ fanpageId: fp.id, idempotencyKey: 'concurrent-key', topic: 'Concurrent' })
      )
    ]);

    expect(r1.job.id).toBe(r2.job.id);
    const countRow = ctx.sqlite
      .prepare("SELECT COUNT(*) as cnt FROM reel_jobs WHERE idempotency_key = 'concurrent-key'")
      .get() as { cnt: number };
    expect(countRow.cnt).toBe(1);
  });

  it('7. Lease generation fencing blocks stale worker A after worker B reclaims', () => {
    const { fp } = seedBase();
    const { job } = service.createReelJob({
      fanpageId: fp.id,
      idempotencyKey: 'lease-fence-1',
      topic: 'Fencing Test'
    });

    const wA = service.claimNextJob('worker-A', '2026-12-06T00:00:00.000Z')!;
    expect(wA.leaseGeneration).toBe(1);

    service.recoverStaleLocks('2026-12-06T00:02:30.000Z', '2026-12-06T00:03:00.000Z');
    const wB = service.claimNextJob('worker-B', '2026-12-06T00:03:01.000Z')!;
    expect(wB.leaseGeneration).toBe(2);

    expect(service.heartbeatJob(wA.id, 'worker-A', wA.leaseGeneration)).toBe(false);
    expect(service.updateJobStageWithLease(wA.id, 'worker-A', wA.leaseGeneration, 'STALE_STAGE')).toBe(false);
    expect(service.heartbeatJob(wB.id, 'worker-B', wB.leaseGeneration)).toBe(true);
    expect(service.updateJobStageWithLease(wB.id, 'worker-B', wB.leaseGeneration, 'SCRIPT_GEN')).toBe(true);
  });

  it('8. Preflight blocks 0001_hardening.sql if existing data violates CHECK without deleting data', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vgn-preflight-'));
    try {
      const dbPath = join(dir, 'bad.db');
      const dbCtx = createDatabase(dbPath);
      const sql0 = readFileSync(resolve('src/db/migrations/0000_init.sql'), 'utf8');
      dbCtx.sqlite.exec(sql0);
      const now = new Date().toISOString();
      dbCtx.sqlite
        .prepare(
          `INSERT INTO fanpage_configs (id, slug, brand_name, slogan, character_reference_path, style_profile_json, voice_provider, voice_id, voice_rate, layout_config_json, music_policy_json, created_at, updated_at)
           VALUES ('fp-1', 'fp-1', 'VGN', 'Slogan', 'ref.jpg', '{}', 'edge-tts', 'v1', '0%', '{}', '{}', ?, ?)`
        )
        .run(now, now);
      dbCtx.sqlite
        .prepare(
          `INSERT INTO reel_jobs (id, fanpage_id, idempotency_key, topic, config_snapshot_json, status, current_stage, retry_count, created_at, updated_at)
           VALUES ('j-bad', 'fp-1', 'k1', 'Topic', '{}', 'BAD_ENUM', 'STAGE', 0, ?, ?)`
        )
        .run(now, now);

      expect(() => runMigrations(dbCtx.sqlite)).toThrow(/Preflight failed/);
      const preserved = dbCtx.sqlite.prepare("SELECT id FROM reel_jobs WHERE id = 'j-bad'").get() as { id: string };
      expect(preserved.id).toBe('j-bad');
      dbCtx.sqlite.close();
    } finally {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // ignore Windows temp file lock
      }
    }
  });
});
