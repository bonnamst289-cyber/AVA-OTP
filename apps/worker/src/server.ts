import http from "node:http";
import os from "node:os";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import type { QueueName } from "@ava-otp/core";

function loadEnv(): void {
  const here = fileURLToPath(new URL(".", import.meta.url));
  const candidates = [
    resolve(process.cwd(), ".env.local"),
    resolve(process.cwd(), ".env"),
    resolve(process.cwd(), "../../.env.local"),
    resolve(process.cwd(), "../../.env"),
    resolve(here, "../../../.env.local"),
    resolve(here, "../../../.env"),
    resolve(here, ".env.local"),
    resolve(here, ".env"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) config({ path: candidate, override: false, quiet: true });
  }
}

loadEnv();

const core = await import("@ava-otp/core");

const WORKER_ID = process.env.WORKER_ID || `${os.hostname()}-${process.pid}`;
const PORT = Number(process.env.PORT || 3100);
const HOST = process.env.WORKER_HOST || "0.0.0.0";
const POLL_INTERVAL_MS = Math.max(500, Number(process.env.WORKER_POLL_INTERVAL_MS || 5000));
const BATCH_SIZE = Math.max(1, Math.min(100, Number(process.env.WORKER_BATCH_SIZE || 10)));
const MAINTENANCE_INTERVAL_MS = Math.max(10_000, Number(process.env.WORKER_MAINTENANCE_INTERVAL_MS || 60_000));
const MAX_BATCHES_PER_TICK = Math.max(1, Math.min(50, Number(process.env.WORKER_MAX_BATCHES_PER_TICK || 5)));
const LOCK_TIMEOUT_SECONDS = Math.max(30, Number(process.env.JOB_LOCK_TIMEOUT_SECONDS || 300));
const LOOP_DISABLED = String(process.env.WORKER_DISABLE_LOOP || "").toLowerCase() === "true";
const startedAt = Date.now();

function log(level: "info" | "warn" | "error", message: string, data?: Record<string, unknown>): void {
  const line = JSON.stringify({ time: new Date().toISOString(), level, workerId: WORKER_ID, message, ...(data ?? {}) });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? "Unknown error");
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(payload);
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        resolveBody({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(new Error("JSON body must be an object"));
          return;
        }
        resolveBody(parsed as Record<string, unknown>);
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", () => reject(new Error("Request stream failed")));
  });
}

function isAuthorized(req: http.IncomingMessage): boolean {
  const expected = process.env.WORKER_API_KEY ?? "";
  if (!expected) return false;
  const headerKey = req.headers["x-worker-key"];
  const bearer = typeof req.headers.authorization === "string" && req.headers.authorization.toLowerCase().startsWith("bearer ")
    ? req.headers.authorization.slice(7).trim()
    : "";
  const provided = (Array.isArray(headerKey) ? headerKey[0] : headerKey) || bearer;
  if (!provided) return false;
  return core.safeEqualString(provided, expected);
}

function parseQueues(value: unknown): QueueName[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new Error("queues must be an array of queue names");
  const allowed = new Set<string>(core.ALL_QUEUES);
  const queues: QueueName[] = [];
  for (const item of value) {
    const name = String(item);
    if (!allowed.has(name)) throw new Error(`Unknown queue: ${name}`);
    queues.push(name as QueueName);
  }
  return queues;
}

/* ───────────────────────── Background loop ───────────────────────── */

let timer: NodeJS.Timeout | null = null;
let shuttingDown = false;
let currentTick: Promise<void> | null = null;
let lastMaintenanceAt = 0;

async function runBackgroundTick(): Promise<void> {
  try {
    let claimedTotal = 0;
    let completedTotal = 0;
    let retriedTotal = 0;
    let deadTotal = 0;
    for (let batch = 0; batch < MAX_BATCHES_PER_TICK; batch += 1) {
      const result = await core.workerTick({
        workerId: WORKER_ID,
        limit: BATCH_SIZE,
        lockTimeoutSeconds: LOCK_TIMEOUT_SECONDS,
      });
      claimedTotal += result.claimed;
      completedTotal += result.completed;
      retriedTotal += result.retried;
      deadTotal += result.dead;
      if (result.recovered > 0) log("warn", "Recovered stale queue jobs", { recovered: result.recovered });
      for (const outcome of result.outcomes) {
        if (outcome.status !== "completed") {
          log("warn", "Job did not complete", { jobId: outcome.id, queue: outcome.queue, jobType: outcome.jobType, status: outcome.status, error: outcome.error });
        }
      }
      if (result.claimed < BATCH_SIZE) break;
    }
    if (claimedTotal > 0) {
      log("info", "Queue tick finished", { claimed: claimedTotal, completed: completedTotal, retried: retriedTotal, dead: deadTotal });
    }
    const now = Date.now();
    if (now - lastMaintenanceAt >= MAINTENANCE_INTERVAL_MS) {
      lastMaintenanceAt = now;
      const maintenance = await core.runMaintenance({ lockTimeoutSeconds: LOCK_TIMEOUT_SECONDS });
      log("info", "Maintenance finished", { ...maintenance });
    }
  } catch (error) {
    log("error", "Background tick failed", { error: errorMessage(error) });
  }
}

function scheduleNext(delayMs: number): void {
  if (shuttingDown) return;
  timer = setTimeout(() => {
    timer = null;
    if (shuttingDown) return;
    currentTick = runBackgroundTick().finally(() => {
      currentTick = null;
      scheduleNext(POLL_INTERVAL_MS);
    });
  }, delayMs);
}

/* ───────────────────────── HTTP control server ───────────────────────── */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://worker.local");
    const method = (req.method || "GET").toUpperCase();

    if (method === "GET" && (url.pathname === "/health" || url.pathname === "/api/health")) {
      const db = await core.dbHealth().catch(() => ({ ok: false, latencyMs: -1 }));
      const stats = await core.queueStats().catch(() => null);
      const loopRunning = !LOOP_DISABLED && !shuttingDown;
      sendJson(res, db.ok ? 200 : 503, {
        ok: db.ok,
        service: "ava-worker",
        workerId: WORKER_ID,
        environment: core.getAppEnv(),
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        loopRunning,
        db,
        queues: stats?.byQueue ?? null,
        time: new Date().toISOString(),
      });
      return;
    }

    if (method === "POST" && (url.pathname === "/tick" || url.pathname === "/run")) {
      if (!isAuthorized(req)) {
        sendJson(res, process.env.WORKER_API_KEY ? 401 : 503, {
          ok: false,
          error: process.env.WORKER_API_KEY ? "Unauthorized" : "WORKER_API_KEY is not configured",
        });
        return;
      }
      let body: Record<string, unknown> = {};
      try {
        body = await readJsonBody(req);
      } catch (error) {
        sendJson(res, 400, { ok: false, error: errorMessage(error) });
        return;
      }
      const queues = parseQueues(body.queues);
      const limit = body.limit === undefined ? BATCH_SIZE : Math.max(1, Math.min(100, Number(body.limit) || BATCH_SIZE));
      const result = await core.workerTick({ queues, limit, workerId: WORKER_ID, lockTimeoutSeconds: LOCK_TIMEOUT_SECONDS });
      log("info", "Manual tick completed", { claimed: result.claimed, completed: result.completed, retried: result.retried, dead: result.dead, recovered: result.recovered });
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    if (method === "POST" && url.pathname === "/maintenance") {
      if (!isAuthorized(req)) {
        sendJson(res, process.env.WORKER_API_KEY ? 401 : 503, {
          ok: false,
          error: process.env.WORKER_API_KEY ? "Unauthorized" : "WORKER_API_KEY is not configured",
        });
        return;
      }
      const result = await core.runMaintenance({ lockTimeoutSeconds: LOCK_TIMEOUT_SECONDS });
      log("info", "Manual maintenance completed", { ...result });
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    sendJson(res, 404, { ok: false, error: "Not found" });
  } catch (error) {
    log("error", "HTTP request failed", { error: errorMessage(error), path: req.url });
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: "Internal worker error" });
    else res.end();
  }
});

server.on("error", (error) => {
  log("error", "Worker HTTP server error", { error: errorMessage(error) });
});

server.listen(PORT, HOST, () => {
  log("info", "AVA OTP worker started", {
    host: HOST,
    port: PORT,
    environment: core.getAppEnv(),
    pollIntervalMs: POLL_INTERVAL_MS,
    batchSize: BATCH_SIZE,
    loopDisabled: LOOP_DISABLED,
  });
  if (!LOOP_DISABLED) {
    lastMaintenanceAt = 0;
    scheduleNext(Math.min(250, POLL_INTERVAL_MS));
  }
});

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  log("info", "Shutting down worker", { signal });
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  await new Promise<void>((resolveClose) => {
    server.close(() => resolveClose());
    setTimeout(resolveClose, 5000).unref();
  });
  if (currentTick) await currentTick.catch(() => undefined);
  await core.closePool().catch(() => undefined);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => {
  log("error", "Unhandled rejection", { error: errorMessage(reason) });
});
process.on("uncaughtException", (error) => {
  log("error", "Uncaught exception", { error: errorMessage(error) });
});
