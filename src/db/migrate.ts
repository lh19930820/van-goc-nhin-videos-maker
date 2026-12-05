import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SqliteClient } from './client.js';

export function runMigrations(sqlite: SqliteClient): void {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const sqlPath = resolve(currentDir, 'migrations', '0000_init.sql');
  const sql = readFileSync(sqlPath, 'utf8');
  sqlite.exec(sql);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const { createDatabase } = await import('./client.js');
  const dbPath = process.env.DATABASE_PATH ?? 'data/vgn-reels.db';
  const { sqlite } = createDatabase(dbPath);
  runMigrations(sqlite);
  sqlite.close();
  console.log(`Migrations applied to ${dbPath}`);
}
