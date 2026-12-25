import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { ConfigurationError, env, envBool, envInt } from "./env";

export type Row = Record<string, any>;
export type DbExecutor = Pick<PoolConnection, "query" | "execute">;

let pool: Pool | null = null;

export function getConnectionOptions() {
  const sslEnabled = envBool("MYSQL_SSL", false);
  const ssl = sslEnabled ? { rejectUnauthorized: envBool("MYSQL_SSL_REJECT_UNAUTHORIZED", true) } : undefined;
  const url = env("DATABASE_URL");
  if (url) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new ConfigurationError("DATABASE_URL is not a valid MySQL connection URL");
    }
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 3306,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: parsed.pathname.replace(/^\//, ""),
      ssl,
    };
  }
  const host = env("MYSQL_HOST", "127.0.0.1");
  const user = env("MYSQL_USER");
  const database = env("MYSQL_DATABASE");
  if (!user || !database) {
    throw new ConfigurationError(
      "Database is not configured. Set DATABASE_URL or MYSQL_HOST/MYSQL_USER/MYSQL_PASSWORD/MYSQL_DATABASE.",
    );
  }
  return {
    host,
    port: envInt("MYSQL_PORT", 3306),
    user,
    password: env("MYSQL_PASSWORD"),
    database,
    ssl,
  };
}

const POOL_BASE = {
  waitForConnections: true,
  connectionLimit: Math.max(1, Math.min(50, envInt("MYSQL_CONNECTION_LIMIT", 10))),
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10_000,
  timezone: "Z" as const,
  decimalNumbers: true,
  supportBigNumbers: true,
  bigNumberStrings: false,
  dateStrings: false,
  multipleStatements: false,
  namedPlaceholders: false,
};

export function getPool(): Pool {
  if (!pool) {
    const opts = getConnectionOptions();
    pool = mysql.createPool({ ...opts, ...POOL_BASE });
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    const current = pool;
    pool = null;
    await current.end().catch(() => undefined);
  }
}

/** Test helper: drops the cached pool so a new environment can be used. */
export async function resetPool(): Promise<void> {
  await closePool();
}

export async function dbQuery<T = Row>(sql: string, params: readonly unknown[] = [], executor?: DbExecutor): Promise<T[]> {
  const runner = executor ?? getPool();
  const [rows] = await runner.query(sql, params as unknown[]);
  return rows as T[];
}

export async function dbOne<T = Row>(
  sql: string,
  params: readonly unknown[] = [],
  executor?: DbExecutor,
): Promise<T | null> {
  const rows = await dbQuery<T>(sql, params, executor);
  return rows.length > 0 ? rows[0] : null;
}

export async function dbExec(sql: string, params: readonly unknown[] = [], executor?: DbExecutor): Promise<ResultSetHeader> {
  const runner = executor ?? getPool();
  const [result] = await runner.query(sql, params as unknown[]);
  return result as ResultSetHeader;
}

export async function withTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback().catch(() => undefined);
    throw error;
  } finally {
    conn.release();
  }
}

export async function dbHealth(): Promise<{ ok: boolean; latencyMs: number }> {
  const started = Date.now();
  try {
    await dbQuery("SELECT 1 AS ok");
    return { ok: true, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, latencyMs: Date.now() - started };
  }
}

/* ───────────────────────── Row helpers ───────────────────────── */

function toCamelCase(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

/** Converts snake_case DB rows into camelCase API objects without touching Dates/Buffers. */
export function camelize<T = any>(value: unknown): T {
  if (value === null || value === undefined) return value as T;
  if (value instanceof Date || Buffer.isBuffer(value)) return value as T;
  if (Array.isArray(value)) return value.map((item) => camelize(item)) as T;
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      out[toCamelCase(key)] = camelize(child);
    }
    return out as T;
  }
  return value as T;
}

export function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export function isDuplicateKeyError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "ER_DUP_ENTRY");
}

export function mysqlDate(date: Date): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

export type { PoolConnection, ResultSetHeader, RowDataPacket };
