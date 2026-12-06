import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';

function withTempDir(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'vgn-mig-runner-'));
  try {
    fn(dir);
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // ignore Windows temp file lock
    }
  }
}

describe('Phase 7A — Migration Runner Atomicity (Real File SQLite)', () => {
  it('1 & 9. Succeeds on real file DB, preserves data, and re-run is idempotent', () => {
    withTempDir((dir) => {
      const dbPath = join(dir, 'app.db');
      const { sqlite } = createDatabase(dbPath);
      const sql0 = readFileSync(resolve('src/db/migrations/0000_init.sql'), 'utf8');
      sqlite.exec(sql0);

      const now = new Date().toISOString();
      sqlite
        .prepare(
          `INSERT INTO fanpage_configs (id, slug, brand_name, slogan, character_reference_path, style_profile_json, voice_provider, voice_id, voice_rate, layout_config_json, music_policy_json, created_at, updated_at)
           VALUES ('fp-1', 'fp-1', 'VGN', 'Slogan', 'ref.jpg', '{}', 'edge-tts', 'v1', '0%', '{}', '{}', ?, ?)`
        )
        .run(now, now);
      sqlite
        .prepare(
          `INSERT INTO reel_jobs (id, fanpage_id, idempotency_key, topic, config_snapshot_json, status, current_stage, retry_count, created_at, updated_at)
           VALUES ('j-1', 'fp-1', 'k-1', 'Topic 1', '{}', 'PENDING', 'TOPIC_INPUT', 0, ?, ?)`
        )
        .run(now, now);

      runMigrations(sqlite);
      runMigrations(sqlite); // idempotent re-run

      const row = sqlite.prepare("SELECT topic, lease_generation FROM reel_jobs WHERE id = 'j-1'").get() as {
        topic: string;
        lease_generation: number;
      };
      expect(row.topic).toBe('Topic 1');
      expect(row.lease_generation).toBe(0);
      sqlite.close();
    });
  });

  it('2, 3 & 8. Mid-migration SQL failure rolls back schema changes, does not record _migrations, and restores foreign_keys=ON', () => {
    withTempDir((dir) => {
      const dbPath = join(dir, 'fail-mid.db');
      const migDir = join(dir, 'migs');
      mkdtempSync(join(dir, 'dummy'));
      const { mkdirSync } = require('node:fs') as typeof import('node:fs');
      mkdirSync(migDir, { recursive: true });
      writeFileSync(
        join(migDir, '0001_bad.sql'),
        `CREATE TABLE temp_test (id TEXT PRIMARY KEY); INVALID SQL SYNTAX HERE;`
      );

      const { sqlite } = createDatabase(dbPath);
      expect(() => runMigrations(sqlite, migDir)).toThrow();

      const tbl = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='temp_test'")
        .get();
      expect(tbl).toBeUndefined();

      const migRow = sqlite.prepare("SELECT name FROM _migrations WHERE name='0001_bad.sql'").get();
      expect(migRow).toBeUndefined();

      const fk = sqlite.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
      expect(fk.foreign_keys).toBe(1);
      sqlite.close();
    });
  });

  it('4 & 8. Failure when recording _migrations rolls back schema changes and restores foreign_keys=ON', () => {
    withTempDir((dir) => {
      const dbPath = join(dir, 'fail-record.db');
      const migDir = join(dir, 'migs');
      const { mkdirSync } = require('node:fs') as typeof import('node:fs');
      mkdirSync(migDir, { recursive: true });
      writeFileSync(join(migDir, '0001_good.sql'), `CREATE TABLE should_rollback (id TEXT PRIMARY KEY);`);

      const { sqlite } = createDatabase(dbPath);
      expect(() =>
        runMigrations(sqlite, migDir, {
          onBeforeRecordMigration: () => {
            throw new Error('Simulated _migrations insert failure');
          }
        })
      ).toThrow(/Simulated _migrations insert failure/);

      const tbl = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='should_rollback'")
        .get();
      expect(tbl).toBeUndefined();

      const fk = sqlite.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
      expect(fk.foreign_keys).toBe(1);
      sqlite.close();
    });
  });

  it('5. Foreign key violation introduced during migration is caught before COMMIT and rolled back', () => {
    withTempDir((dir) => {
      const dbPath = join(dir, 'fk-viol.db');
      const migDir = join(dir, 'migs');
      const { mkdirSync } = require('node:fs') as typeof import('node:fs');
      mkdirSync(migDir, { recursive: true });
      writeFileSync(
        join(migDir, '0001_hardening.sql'),
        `CREATE TABLE parent (id TEXT PRIMARY KEY);
         CREATE TABLE child (id TEXT PRIMARY KEY, parent_id TEXT NOT NULL REFERENCES parent(id));
         INSERT INTO child (id, parent_id) VALUES ('c1', 'missing-parent');`
      );

      const { sqlite } = createDatabase(dbPath);
      expect(() => runMigrations(sqlite, migDir)).toThrow(/Foreign key check failed before COMMIT/);

      const tbl = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='child'")
        .get();
      expect(tbl).toBeUndefined();
      sqlite.close();
    });
  });

  it('6 & 7. Preflight detects CHECK and composite FK violations across tables without deleting data', () => {
    withTempDir((dir) => {
      const dbPath = join(dir, 'preflight.db');
      const { sqlite } = createDatabase(dbPath);
      const sql0 = readFileSync(resolve('src/db/migrations/0000_init.sql'), 'utf8');
      sqlite.exec(sql0);

      const now = new Date().toISOString();
      sqlite
        .prepare(
          `INSERT INTO fanpage_configs (id, slug, brand_name, slogan, character_reference_path, style_profile_json, voice_provider, voice_id, voice_rate, layout_config_json, music_policy_json, created_at, updated_at)
           VALUES ('fp-1', 'fp-1', 'VGN', 'Slogan', 'ref.jpg', '{}', 'edge-tts', 'v1', '0%', '{}', '{}', ?, ?)`
        )
        .run(now, now);
      sqlite
        .prepare(
          `INSERT INTO reel_jobs (id, fanpage_id, idempotency_key, topic, config_snapshot_json, status, current_stage, retry_count, created_at, updated_at)
           VALUES ('j-1', 'fp-1', 'k-1', 'T1', '{}', 'PENDING', 'S', 0, ?, ?),
                  ('j-2', 'fp-1', 'k-2', 'T2', '{}', 'PENDING', 'S', 0, ?, ?)`
        )
        .run(now, now, now, now);
      sqlite
        .prepare(
          `INSERT INTO script_versions (id, job_id, version, title, narration_vi, subtitle_text, estimated_duration_s, is_approved, created_at)
           VALUES ('sv-1', 'j-1', 1, 'T', 'N', 'S', 24, 1, ?)`
        )
        .run(now);
      // Composite FK violation: scene belongs to j-2 while sv-1 belongs to j-1
      sqlite
        .prepare(
          `INSERT INTO scene_records (id, job_id, script_version_id, scene_index, narration_segment, duration_s, animation_mode, image_prompt, status, created_at, updated_at)
           VALUES ('sc-bad', 'j-2', 'sv-1', 0, 'seg', 4, '2D_RIG', 'p', 'PENDING', ?, ?)`
        )
        .run(now, now);

      expect(() => runMigrations(sqlite)).toThrow(/Preflight failed \(scene_records CHECK & composite FK\)/);

      const preserved = sqlite.prepare("SELECT id FROM scene_records WHERE id = 'sc-bad'").get() as { id: string };
      expect(preserved.id).toBe('sc-bad');

      const fk = sqlite.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
      expect(fk.foreign_keys).toBe(1);
      sqlite.close();
    });
  });
});
