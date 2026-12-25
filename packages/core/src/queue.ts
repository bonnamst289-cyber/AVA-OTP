import { dbExec, dbOne, dbQuery, withTransaction, type DbExecutor } from "./db";
import type { ResultSetHeader } from "./db";

export class JobPermanentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JobPermanentError";
  }
}

export const ALL_QUEUES = ["email", "sms", "voice", "campaign", "webhook", "maintenance", "reconcile", "notification"] as const;
export type QueueName = (typeof ALL_QUEUES)[number];

export interface QueueJob {
  id: number;
  queue: QueueName;
  job_type: string;
  payload: any;
  status: string;
  priority: number;
  attempts: number;
  max_attempts: number;
  available_at: Date;
  locked_at: Date | null;
  locked_by: string | null;
  last_error: string | null;
  idempotency_key: string | null;
  completed_at: Date | null;
  created_at: Date;
}

export interface EnqueueInput {
  queue: QueueName;
  jobType: string;
  payload: Record<string, unknown>;
  priority?: number;
  availableAt?: Date | null;
  maxAttempts?: number;
  idempotencyKey?: string | null;
  executor?: DbExecutor;
}

export async function enqueueJob(input: EnqueueInput): Promise<number | null> {
  const run = async (ex?: DbExecutor): Promise<number | null> => {
    const result = await dbExec(
      `INSERT IGNORE INTO queue_jobs (queue, job_type, payload, priority, max_attempts, available_at, idempotency_key)
       VALUES (?, ?, CAST(? AS JSON), ?, ?, COALESCE(?, NOW(3)), ?)`,
      [
        input.queue,
        input.jobType,
        JSON.stringify(input.payload ?? {}),
        Math.max(-100, Math.min(100, input.priority ?? 5)),
        Math.max(1, Math.min(20, input.maxAttempts ?? 5)),
        input.availableAt ?? null,
        input.idempotencyKey ?? null,
      ],
      ex,
    );
    if (result.insertId) return Number(result.insertId);
    if (input.idempotencyKey) {
      const row = await dbOne<{ id: number }>("SELECT id FROM queue_jobs WHERE idempotency_key = ? LIMIT 1", [input.idempotencyKey], ex);
      return row ? Number(row.id) : null;
    }
    return null;
  };
  return input.executor ? run(input.executor) : run();
}

export async function claimJobs(queues: QueueName[], limit: number, workerId: string): Promise<QueueJob[]> {
  const batchSize = Math.max(1, Math.min(100, limit));
  const queueList = queues.length > 0 ? queues : [...ALL_QUEUES];
  return withTransaction(async (conn) => {
    const ex = conn as unknown as DbExecutor;
    const placeholders = queueList.map(() => "?").join(",");
    const rows = await dbQuery<QueueJob>(
      `SELECT * FROM queue_jobs
       WHERE status = 'pending' AND queue IN (${placeholders}) AND available_at <= NOW(3)
       ORDER BY priority ASC, available_at ASC, id ASC
       LIMIT ${batchSize} FOR UPDATE SKIP LOCKED`,
      queueList,
      ex,
    );
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    await dbQuery(
      `UPDATE queue_jobs SET status = 'processing', locked_at = NOW(3), locked_by = ?, attempts = attempts + 1
       WHERE id IN (${ids.map(() => "?").join(",")})`,
      [workerId, ...ids],
      ex,
    );
    return rows.map((r) => ({
      ...r,
      status: "processing",
      attempts: Number(r.attempts) + 1,
      locked_at: new Date(),
      locked_by: workerId,
    }));
  });
}

export async function completeJob(jobId: number, workerId: string): Promise<void> {
  await dbExec(
    "UPDATE queue_jobs SET status = 'completed', completed_at = NOW(3), locked_by = NULL, last_error = NULL WHERE id = ? AND locked_by = ?",
    [jobId, workerId],
  );
}

export async function failJob(job: QueueJob, workerId: string, errorMessage: string, forceTerminal = false): Promise<"pending" | "dead"> {
  const terminal = forceTerminal || Number(job.attempts) >= Number(job.max_attempts);
  const message = String(errorMessage || "Job failed").slice(0, 1000);
  if (terminal) {
    await dbExec(
      "UPDATE queue_jobs SET status = 'dead', locked_by = NULL, last_error = ? WHERE id = ? AND locked_by = ?",
      [message, job.id, workerId],
    );
    return "dead";
  }
  const backoffSeconds = Math.min(3600, 15 * 2 ** Math.max(0, Number(job.attempts) - 1));
  await dbExec(
    `UPDATE queue_jobs SET status = 'pending', locked_by = NULL, last_error = ?, available_at = DATE_ADD(NOW(3), INTERVAL ? SECOND)
     WHERE id = ? AND locked_by = ?`,
    [message, backoffSeconds, job.id, workerId],
  );
  return "pending";
}

/** Releases jobs stuck in "processing" after a worker crash or cPanel restart. */
export async function recoverStaleJobs(lockTimeoutSeconds: number): Promise<number> {
  const timeout = Math.max(30, lockTimeoutSeconds);
  const result = await dbExec(
    `UPDATE queue_jobs
     SET status = IF(attempts >= max_attempts, 'dead', 'pending'), locked_by = NULL, locked_at = NULL,
         last_error = 'Recovered stale worker lock',
         available_at = IF(attempts >= max_attempts, available_at, NOW(3))
     WHERE status = 'processing' AND locked_at < DATE_SUB(NOW(3), INTERVAL ? SECOND)`,
    [timeout],
  );
  return result.affectedRows;
}

export async function rerunDeadJob(jobId: number): Promise<boolean> {
  const result = await dbExec(
    "UPDATE queue_jobs SET status = 'pending', attempts = 0, available_at = NOW(3), locked_by = NULL, locked_at = NULL, last_error = NULL WHERE id = ? AND status = 'dead'",
    [jobId],
  );
  return result.affectedRows > 0;
}

export async function queueStats() {
  const rows = await dbQuery<any>(
    `SELECT queue, status, COUNT(*) AS count, MIN(available_at) AS oldest_available
     FROM queue_jobs WHERE status IN ('pending','processing','dead') GROUP BY queue, status ORDER BY queue, status`,
  );
  const recent = await dbQuery<any>(
    `SELECT id, queue, job_type, status, attempts, max_attempts, last_error, available_at, created_at, completed_at
     FROM queue_jobs WHERE status IN ('pending','processing','dead') ORDER BY id DESC LIMIT 25`,
  );
  const totals: Record<string, { pending: number; processing: number; dead: number }> = {};
  for (const row of rows) {
    const key = String(row.queue);
    totals[key] ??= { pending: 0, processing: 0, dead: 0 };
    if (row.status === "pending") totals[key].pending = Number(row.count);
    if (row.status === "processing") totals[key].processing = Number(row.count);
    if (row.status === "dead") totals[key].dead = Number(row.count);
  }
  return { byQueue: totals, recent };
}

export async function listJobs(filters: { status?: string; queue?: string; limit?: number } = {}) {
  const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
  const where: string[] = ["1=1"];
  const params: unknown[] = [];
  if (filters.status) {
    where.push("status = ?");
    params.push(filters.status);
  }
  if (filters.queue) {
    where.push("queue = ?");
    params.push(filters.queue);
  }
  return dbQuery<any>(
    `SELECT id, queue, job_type, status, priority, attempts, max_attempts, last_error, available_at, locked_by, completed_at, created_at
     FROM queue_jobs WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT ${limit}`,
    params,
  );
}

export type { ResultSetHeader };
