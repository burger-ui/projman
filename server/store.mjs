import { DatabaseSync } from 'node:sqlite';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function openStore(directory, migrationDirectory) {
  const photos = join(directory, 'photos');
  mkdirSync(photos, { recursive: true });
  const sqlite = new DatabaseSync(join(directory, 'campusfix.sqlite'));
  sqlite.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY);
  `);
  const migrations = readdirSync(migrationDirectory).filter(name => name.endsWith('.sql')).sort();
  const applied = sqlite.prepare('SELECT name FROM schema_migrations WHERE name = ?');
  for (const name of migrations) {
    if (applied.get(name)) continue;
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      if (!applied.get(name)) {
        sqlite.exec(readFileSync(join(migrationDirectory, name), 'utf8'));
        sqlite.prepare('INSERT INTO schema_migrations VALUES (?)').run(name);
      }
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      sqlite.close();
      throw error;
    }
  }

  function makeStatement(sql, args = []) {
    const query = sqlite.prepare(sql);
    const execute = () => {
      if (query.columns().length) return { results: query.all(...args) };
      return { results: [], meta: query.run(...args) };
    };
    return {
      bind: (...values) => makeStatement(sql, values),
      first: () => query.get(...args) ?? null,
      all: execute,
      run: execute,
    };
  }

  return {
    DB: {
      prepare: makeStatement,
      batch(statements) {
        sqlite.exec('BEGIN IMMEDIATE');
        try {
          const results = statements.map(statement => statement.run());
          sqlite.exec('COMMIT');
          return results;
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        }
      },
    },
    BUCKET: {
      put: (key, bytes) => writeFile(join(photos, key), new Uint8Array(bytes), { flag: 'wx' }),
      delete: key => unlink(join(photos, key)),
      async get(key) {
        try {
          return { body: await readFile(join(photos, key)) };
        } catch (error) {
          if (error.code === 'ENOENT') return null;
          throw error;
        }
      },
    },
    close: () => sqlite.close(),
  };
}
