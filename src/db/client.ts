import { createRequire } from 'node:module';
import type { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';

const require = createRequire(import.meta.url);
const { DatabaseSync: NodeDatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

export type SqliteClient = DatabaseSync;
export type AppDatabase = ReturnType<typeof createDatabase>['db'];

function wrapForDrizzle(sqlite: DatabaseSync) {
  return new Proxy(sqlite, {
    get(target, prop, receiver) {
      if (prop === 'prepare') {
        return (sqlText: string) => {
          const stmt = target.prepare(sqlText);
          return new Proxy(stmt, {
            get(sTarget, sProp) {
              if (sProp === 'raw') {
                return () => ({
                  all: (...params: unknown[]) =>
                    (sTarget.all(...(params as never[])) as Record<string, unknown>[]).map((r) =>
                      Object.values(r)
                    ),
                  get: (...params: unknown[]) => {
                    const row = sTarget.get(...(params as never[])) as Record<string, unknown> | undefined;
                    return row ? Object.values(row) : undefined;
                  }
                });
              }
              const val = Reflect.get(sTarget, sProp);
              return typeof val === 'function' ? val.bind(sTarget) : val;
            }
          });
        };
      }
      const val = Reflect.get(target, prop, receiver);
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });
}

export function createDatabase(dbPath: string) {
  const sqlite = new NodeDatabaseSync(dbPath);
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') {
    sqlite.exec('PRAGMA journal_mode = WAL;');
  }
  const db = drizzle(wrapForDrizzle(sqlite) as never, { schema });
  return { db, sqlite };
}
