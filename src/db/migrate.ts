import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SqliteClient } from './client.js';

export function preflightHardeningCheck(sqlite: SqliteClient): void {
  const tableExists = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='reel_jobs'")
    .get();
  if (!tableExists) return;

  const checks: Array<{ name: string; query: string }> = [
    {
      name: 'reel_jobs CHECK',
      query: `SELECT id FROM reel_jobs WHERE retry_count < 0 OR status NOT IN ('PENDING','RUNNING','QC_RUNNING','PENDING_APPROVAL','APPROVED','REJECTED','FAILED','CANCELLED')`
    },
    {
      name: 'script_versions CHECK',
      query: `SELECT id FROM script_versions WHERE version <= 0 OR estimated_duration_s <= 0 OR is_approved NOT IN (0, 1)`
    },
    {
      name: 'scene_records CHECK & composite FK',
      query: `SELECT sr.id FROM scene_records sr LEFT JOIN script_versions sv ON sv.id = sr.script_version_id AND sv.job_id = sr.job_id WHERE sr.scene_index < 0 OR sr.duration_s <= 0 OR sr.animation_mode NOT IN ('2D_RIG','AI_I2V') OR sr.status NOT IN ('PENDING','RUNNING','COMPLETED','FAILED') OR sv.id IS NULL`
    },
    {
      name: 'scene_attempts CHECK',
      query: `SELECT id FROM scene_attempts WHERE attempt_number <= 0 OR status NOT IN ('PENDING','RUNNING','COMPLETED','FAILED')`
    },
    {
      name: 'audio_assets CHECK & composite FK',
      query: `SELECT aa.id FROM audio_assets aa LEFT JOIN script_versions sv ON sv.id = aa.script_version_id AND sv.job_id = aa.job_id WHERE aa.duration_s <= 0 OR aa.type NOT IN ('VOICE','MUSIC') OR sv.id IS NULL`
    },
    {
      name: 'qc_reports CHECK & composite FK',
      query: `SELECT qc.id FROM qc_reports qc LEFT JOIN script_versions sv ON sv.id = qc.script_version_id AND sv.job_id = qc.job_id WHERE qc.overall_status NOT IN ('APPROVED','REJECTED','PENDING_REVIEW') OR sv.id IS NULL`
    },
    {
      name: 'approval_records CHECK & composite FK',
      query: `SELECT ap.id FROM approval_records ap LEFT JOIN script_versions sv ON sv.id = ap.script_version_id AND sv.job_id = ap.job_id LEFT JOIN qc_reports qc ON qc.id = ap.qc_report_id AND qc.job_id = ap.job_id AND qc.script_version_id = ap.script_version_id AND qc.video_id = ap.video_version WHERE ap.decision NOT IN ('APPROVED','REJECTED') OR sv.id IS NULL OR qc.id IS NULL`
    },
    {
      name: 'job_event_logs CHECK',
      query: `SELECT id FROM job_event_logs WHERE (scene_index IS NOT NULL AND scene_index < 0) OR level NOT IN ('INFO','WARN','ERROR')`
    }
  ];

  for (const c of checks) {
    const bad = sqlite.prepare(c.query).all();
    if (bad.length > 0) {
      throw new Error(`Preflight failed (${c.name}): ${JSON.stringify(bad)}`);
    }
  }
}

export interface MigrationHooks {
  onBeforeRecordMigration?: (file: string, sqlite: SqliteClient) => void;
}

export function runMigrations(
  sqlite: SqliteClient,
  migrationsDirOverride?: string,
  hooks?: MigrationHooks
): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name TEXT PRIMARY KEY NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const currentDir = dirname(fileURLToPath(import.meta.url));
  const migrationsDir = migrationsDirOverride ?? resolve(currentDir, 'migrations');
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const applied = new Set(
    (sqlite.prepare('SELECT name FROM _migrations').all() as Array<{ name: string }>).map((r) => r.name)
  );

  for (const file of files) {
    if (applied.has(file)) continue;

    const sql = readFileSync(resolve(migrationsDir, file), 'utf8');
    const needsRebuild = file === '0001_hardening.sql';

    if (needsRebuild) {
      sqlite.exec('PRAGMA foreign_keys = OFF;');
      const fkState = sqlite.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
      if (fkState.foreign_keys !== 0) {
        sqlite.exec('PRAGMA foreign_keys = ON;');
        throw new Error('Failed to disable PRAGMA foreign_keys before table-rebuild migration');
      }
    }

    try {
      sqlite.exec('BEGIN IMMEDIATE;');
      try {
        if (needsRebuild) {
          preflightHardeningCheck(sqlite);
        }

        sqlite.exec(sql);

        const fkViolations = sqlite.prepare('PRAGMA foreign_key_check').all();
        if (fkViolations.length > 0) {
          throw new Error(`Foreign key check failed before COMMIT: ${JSON.stringify(fkViolations)}`);
        }

        hooks?.onBeforeRecordMigration?.(file, sqlite);

        sqlite
          .prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)')
          .run(file, new Date().toISOString());

        sqlite.exec('COMMIT;');
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK;');
        } catch {
          // ignore if already rolled back
        }
        throw err;
      }
    } finally {
      sqlite.exec('PRAGMA foreign_keys = ON;');
      const fkAfter = sqlite.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
      if (fkAfter.foreign_keys !== 1) {
        throw new Error('Failed to re-enable PRAGMA foreign_keys after migration');
      }
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const { createDatabase } = await import('./client.js');
  const dbPath = process.env.DATABASE_PATH ?? 'data/vgn-reels.db';
  const { sqlite } = createDatabase(dbPath);
  runMigrations(sqlite);
  sqlite.close();
  console.log(`Migrations applied to ${dbPath}`);
}
