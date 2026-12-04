import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DbQueryExecutor } from './types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, 'migrations');

export interface MigrationFile {
  version: string;
  name: string;
  sql: string;
  checksum: string;
}

export interface MigrationRunSummary {
  applied: string[];
  skipped: string[];
  totalAvailable: number;
}

/**
 * Splits a SQL migration script into executable statements while respecting
 * single-quoted strings and line comments so both `pg` and embedded PostgreSQL
 * engines execute every DDL statement cleanly inside a transaction.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inLineComment = false;

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        current += ch;
      }
      continue;
    }

    if (!inSingleQuote && ch === '-' && next === '-') {
      inLineComment = true;
      i += 1;
      continue;
    }

    if (ch === "'") {
      if (inSingleQuote && next === "'") {
        current += "''";
        i += 1;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }

    if (!inSingleQuote && ch === ';') {
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }

    current += ch;
  }

  const trailing = current.trim();
  if (trailing.length > 0) {
    statements.push(trailing);
  }
  return statements;
}

export function loadMigrationFiles(
  migrationsDir = DEFAULT_MIGRATIONS_DIR
): MigrationFile[] {
  if (!fs.existsSync(migrationsDir)) {
    return [];
  }
  const entries = fs
    .readdirSync(migrationsDir)
    .filter((f) => /^\d+_.*\.sql$/i.test(f))
    .sort((a, b) => a.localeCompare(b));

  return entries.map((filename) => {
    const fullPath = path.join(migrationsDir, filename);
    const sql = fs.readFileSync(fullPath, 'utf8');
    const version = filename.split('_')[0];
    const normalizedSql = sql.replace(/\r\n/g, '\n');
    const checksum = crypto.createHash('sha256').update(normalizedSql, 'utf8').digest('hex');
    return {
      version,
      name: filename,
      sql,
      checksum,
    };
  });
}

export async function runMigrations(
  db: DbQueryExecutor,
  migrationsDir = DEFAULT_MIGRATIONS_DIR
): Promise<MigrationRunSummary> {
  const files = loadMigrationFiles(migrationsDir);

  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const existingResult = await db.query<{
    version: string;
    name: string;
    checksum: string;
  }>('SELECT version, name, checksum FROM schema_migrations ORDER BY version ASC');

  const existingByVersion = new Map(
    existingResult.rows.map((row) => [row.version, row])
  );

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const existing = existingByVersion.get(file.version);
    if (existing) {
      if (existing.checksum !== file.checksum) {
        throw new Error(
          `Migration checksum mismatch for ${file.name}: expected ${existing.checksum}, got ${file.checksum}. Never edit already-applied migrations.`
        );
      }
      skipped.push(file.name);
      continue;
    }

    const statements = splitSqlStatements(file.sql);
    await db.withTransaction(async (tx) => {
      for (const stmt of statements) {
        await tx.query(stmt);
      }
      await tx.query(
        'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
        [file.version, file.name, file.checksum]
      );
    });

    applied.push(file.name);
  }

  return {
    applied,
    skipped,
    totalAvailable: files.length,
  };
}
