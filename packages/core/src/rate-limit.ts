import { dbExec, dbOne } from "./db";
import { sha256Hex } from "./crypto";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  count: number;
  retryAfterSeconds: number;
  bucketKey: string;
}

/**
 * Fixed-window rate limiter backed by MySQL. The bucket key includes the window
 * index, so increments are atomic via ON DUPLICATE KEY UPDATE and old windows
 * naturally expire. Subjects are hashed so phone numbers/IPs are not stored raw.
 */
export async function consumeRateLimit(
  scope: string,
  subject: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const windowMs = Math.max(1, windowSeconds) * 1000;
  const now = Date.now();
  const windowIndex = Math.floor(now / windowMs);
  const expiresAt = new Date((windowIndex + 1) * windowMs);
  const bucketKey = `${scope}:${sha256Hex(subject).slice(0, 32)}:${windowIndex}`;
  const max = Math.max(1, limit);

  await dbExec(
    `INSERT INTO rate_limits (bucket_key, counter, expires_at) VALUES (?, 1, ?)
     ON DUPLICATE KEY UPDATE counter = counter + 1`,
    [bucketKey, expiresAt],
  );
  const row = await dbOne<{ counter: number }>("SELECT counter FROM rate_limits WHERE bucket_key = ? LIMIT 1", [bucketKey]);
  const count = Number(row?.counter ?? 1);
  return {
    allowed: count <= max,
    limit: max,
    count,
    remaining: Math.max(0, max - count),
    retryAfterSeconds: Math.max(1, Math.ceil((expiresAt.getTime() - now) / 1000)),
    bucketKey,
  };
}

export async function cleanupExpiredRateLimits(): Promise<number> {
  const result = await dbExec("DELETE FROM rate_limits WHERE expires_at < NOW(3) LIMIT 5000");
  return result.affectedRows;
}
