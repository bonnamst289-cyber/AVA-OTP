import os from "node:os";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

function loadEnv(): void {
  const here = fileURLToPath(new URL(".", import.meta.url));
  for (const candidate of [
    resolve(process.cwd(), ".env.local"),
    resolve(process.cwd(), ".env"),
    resolve(process.cwd(), "../../.env.local"),
    resolve(process.cwd(), "../../.env"),
    resolve(here, "../../../.env.local"),
    resolve(here, "../../../.env"),
  ]) {
    if (existsSync(candidate)) config({ path: candidate, override: false, quiet: true });
  }
}

loadEnv();

const core = await import("@ava-otp/core");

const workerId = process.env.WORKER_ID || `once-${os.hostname()}-${process.pid}`;
const batchSize = Math.max(1, Math.min(100, Number(process.env.WORKER_BATCH_SIZE || 10)));
const maxBatches = Math.max(1, Math.min(200, Number(process.env.WORKER_ONCE_MAX_BATCHES || 50)));
const lockTimeoutSeconds = Math.max(30, Number(process.env.JOB_LOCK_TIMEOUT_SECONDS || 300));

try {
  const recovered = await core.recoverStaleJobs(lockTimeoutSeconds);
  const maintenance = await core.runMaintenance({ lockTimeoutSeconds });
  let claimed = 0;
  let completed = 0;
  let retried = 0;
  let dead = 0;
  const failures: { jobId: number; jobType: string; status: string; error?: string }[] = [];
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const result = await core.drainQueueOnce({ workerId, limit: batchSize });
    claimed += result.claimed;
    completed += result.completed;
    retried += result.retried;
    dead += result.dead;
    for (const outcome of result.outcomes) {
      if (outcome.status !== "completed") failures.push({ jobId: outcome.id, jobType: outcome.jobType, status: outcome.status, error: outcome.error });
    }
    if (result.claimed < batchSize) break;
  }
  console.log(
    JSON.stringify({
      ok: dead === 0,
      workerId,
      recovered,
      maintenance,
      claimed,
      completed,
      retried,
      dead,
      failures,
    }),
  );
  if (dead > 0) process.exitCode = 1;
} catch (error) {
  console.error(`Worker run failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await core.closePool().catch(() => undefined);
}
