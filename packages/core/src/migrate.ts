import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { getConnectionOptions } from "./db";

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

/**
 * Applies pending SQL migrations in filename order. Each file runs once and is
 * recorded in schema_migrations. Safe to run repeatedly.
 */
export async function runMigrations(migrationsDir?: string): Promise<MigrationResult> {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const dir = migrationsDir ?? path.resolve(currentDir, "..", "migrations");
  const conn = await mysql.createConnection({ ...getConnectionOptions(), multipleStatements: true });
  const applied: string[] = [];
  const skipped: string[] = [];
  try {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        name VARCHAR(191) NOT NULL,
        applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (id),
        UNIQUE KEY uq_schema_migrations_name (name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
    const [rows] = await conn.query("SELECT name FROM schema_migrations");
    const done = new Set((rows as { name: string }[]).map((r) => r.name));
    for (const file of files) {
      if (done.has(file)) {
        skipped.push(file);
        continue;
      }
      const sql = await readFile(`${dir}/${file}`, "utf8");
      try {
        await conn.query(sql);
        await conn.query("INSERT INTO schema_migrations (name) VALUES (?)", [file]);
        applied.push(file);
      } catch (error) {
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
      }
    }
    return { applied, skipped };
  } finally {
    await conn.end();
  }
}
