import { open } from '@op-engineering/op-sqlite';
import { drizzle } from 'drizzle-orm/op-sqlite';
import * as schema from './schema';
import { MIGRATIONS } from './migrations';

// ---------------------------------------------------------------------------
// Singleton DB instance
// ---------------------------------------------------------------------------
let _db: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function getDb() {
  if (!_db) {
    throw new Error('DB not initialised — call initDb() first');
  }
  return _db;
}

// ---------------------------------------------------------------------------
// initDb — call once at app startup before rendering screens
// ---------------------------------------------------------------------------
export async function initDb(): Promise<void> {
  const sqlite = open({ name: 'flowr.db' });

  sqlite.execute('PRAGMA journal_mode = WAL;');
  sqlite.execute('PRAGMA foreign_keys = ON;');

  await runMigrations(sqlite);

  _db = drizzle(sqlite, { schema });
}

// ---------------------------------------------------------------------------
// runMigrations
// Tracks applied migrations in a _migrations table.
// Each entry in MIGRATIONS[] is a single SQL string (may contain multiple
// statements separated by semicolons).
// ---------------------------------------------------------------------------
async function runMigrations(sqlite: ReturnType<typeof open>): Promise<void> {
  sqlite.execute(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id     INTEGER PRIMARY KEY AUTOINCREMENT,
      name   TEXT NOT NULL UNIQUE,
      run_at INTEGER NOT NULL
    );
  `);

  for (let i = 0; i < MIGRATIONS.length; i++) {
    const name = `migration_${String(i).padStart(4, '0')}`;

    const result = sqlite.execute(
      'SELECT id FROM _migrations WHERE name = ?',
      [name],
    );
    if ((result.rows?._array ?? []).length > 0) continue;

    const statements = MIGRATIONS[i]
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);

    for (const stmt of statements) {
      sqlite.execute(stmt + ';');
    }

    sqlite.execute(
      'INSERT INTO _migrations (name, run_at) VALUES (?, ?)',
      [name, Date.now()],
    );
  }
}
