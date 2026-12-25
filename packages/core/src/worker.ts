import { dbExec } from "./db";
import { ALL_QUEUES, claimJobs, completeJob, enqueueJob, failJob, JobPermanentError, recoverStaleJobs, type QueueJob, type QueueName } from "./queue";
import { processOtpSendJob, reconcileOtpCallJob, expireStaleOtpRequests } from "./otp";
import { campaignWorkerTick, dispatchCampaignJob, processCampaignCallJob, reconcileCampaignCallJob } from "./campaigns";
import { deliverWebhook } from "./webhooks";
import { sendSms } from "./adapters/sms";
import { expireSubscriptions } from "./billing";
import { cleanupExpiredRateLimits } from "./rate-limit";
import { normalizePhone } from "./phone";
import { envInt } from "./env";

export interface JobOutcome {
  id: number;
  queue: string;
  jobType: string;
  status: "completed" | "pending" | "dead";
  result?: unknown;
  error?: string;
}

export interface DrainResult {
  workerId: string;
  claimed: number;
  completed: number;
  retried: number;
  dead: number;
  outcomes: JobOutcome[];
}

function isTransientSmsError(code?: string | null): boolean {
  if (!code) return false;
  return code === "PROVIDER_UNREACHABLE" || /^HTTP_5\d\d$/.test(code);
}

async function sendAdminAlertSms(payload: Record<string, unknown>): Promise<{ outcome: string; provider: string }> {
  const rawPhone = String(payload.phone ?? "").trim();
  const message = String(payload.message ?? "").trim();
  if (!rawPhone || !message) throw new JobPermanentError("Admin alert SMS payload is missing phone or message.");
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new JobPermanentError("Admin alert phone number is invalid.");
  const result = await sendSms({ to: phone, message: message.slice(0, 1000) });
  const ticketId = payload.ticketId ? String(payload.ticketId).slice(0, 64) : null;
  await dbExec(
    `INSERT INTO provider_events (provider_type, provider_key, event_type, reference_id, status, message, payload)
     VALUES ('sms', ?, 'admin_alert', ?, ?, ?, CAST(? AS JSON))`,
    [
      result.provider,
      ticketId,
      result.accepted ? "success" : "failed",
      (result.accepted ? `Admin alert submitted (${result.status})` : result.errorMessage || "Admin alert SMS failed").slice(0, 500),
      JSON.stringify({ provider: result.provider, status: result.status, errorCode: result.errorCode ?? null }),
    ],
  ).catch(() => undefined);
  if (result.accepted) return { outcome: result.status, provider: result.provider };
  const text = result.errorMessage || "Admin alert SMS was rejected by the provider.";
  if (isTransientSmsError(result.errorCode)) throw new Error(text);
  throw new JobPermanentError(text);
}

export async function runMaintenance(options: { lockTimeoutSeconds?: number } = {}): Promise<{
  otpExpired: number;
  campaign: { activated: number; nudged: number };
  subscriptionsExpired: number;
  rateLimitsCleaned: number;
  staleJobsRecovered: number;
}> {
  const otp = await expireStaleOtpRequests(500);
  const campaign = await campaignWorkerTick();
  const subscriptions = await expireSubscriptions();
  const rateLimits = await cleanupExpiredRateLimits();
  const recovered = await recoverStaleJobs(options.lockTimeoutSeconds ?? envInt("JOB_LOCK_TIMEOUT_SECONDS", 300));
  return {
    otpExpired: otp.expired,
    campaign,
    subscriptionsExpired: subscriptions.expired,
    rateLimitsCleaned: rateLimits,
    staleJobsRecovered: recovered,
  };
}

export async function processJob(job: QueueJob): Promise<unknown> {
  const payload = (job.payload && typeof job.payload === "object" ? job.payload : {}) as Record<string, any>;
  switch (job.job_type) {
    case "otp.email.send":
    case "otp.sms.send":
    case "otp.calling.send":
      return processOtpSendJob(payload);
    case "otp.reconcile_call":
      return reconcileOtpCallJob(payload);
    case "campaign.dispatch":
      return dispatchCampaignJob(payload);
    case "campaign.call":
      return processCampaignCallJob(payload);
    case "campaign.reconcile_call":
      return reconcileCampaignCallJob(payload);
    case "webhook.deliver": {
      const deliveryId = String(payload.deliveryId ?? "");
      if (!deliveryId) throw new JobPermanentError("Webhook delivery job is missing deliveryId.");
      const result = await deliverWebhook(deliveryId);
      if (!result.delivered) return { delivered: false, status: result.status, outcome: "failed" };
      return { delivered: true, status: result.status, outcome: "delivered" };
    }
    case "notification.admin_sms":
      return sendAdminAlertSms(payload);
    case "maintenance.run": {
      const result = await runMaintenance();
      return { outcome: "maintenance", ...result };
    }
    default:
      throw new JobPermanentError(`Unknown job type: ${job.job_type}`);
  }
}

export async function drainQueueOnce(options: { queues?: QueueName[]; limit?: number; workerId?: string } = {}): Promise<DrainResult> {
  const workerId = options.workerId || `worker-${process.pid}`;
  const queues = options.queues && options.queues.length > 0 ? options.queues : [...ALL_QUEUES];
  const limit = Math.max(1, Math.min(100, options.limit ?? envInt("WORKER_BATCH_SIZE", 10)));
  const jobs = await claimJobs(queues, limit, workerId);
  const outcomes: JobOutcome[] = [];
  let completed = 0;
  let retried = 0;
  let dead = 0;

  for (const job of jobs) {
    try {
      const result = await processJob(job);
      await completeJob(job.id, workerId);
      completed += 1;
      outcomes.push({ id: job.id, queue: job.queue, jobType: job.job_type, status: "completed", result });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error ?? "Job failed");
      const permanent = error instanceof JobPermanentError;
      let state: "pending" | "dead" = "dead";
      try {
        state = await failJob(job, workerId, message, permanent);
      } catch {
        state = "dead";
      }
      if (state === "dead") dead += 1;
      else retried += 1;
      outcomes.push({ id: job.id, queue: job.queue, jobType: job.job_type, status: state, error: message.slice(0, 500) });
    }
  }

  return { workerId, claimed: jobs.length, completed, retried, dead, outcomes };
}

/** Reclaims stale locks, then processes one batch across all queues. */
export async function workerTick(options: { queues?: QueueName[]; limit?: number; workerId?: string; lockTimeoutSeconds?: number } = {}): Promise<DrainResult & { recovered: number }> {
  const recovered = await recoverStaleJobs(options.lockTimeoutSeconds ?? envInt("JOB_LOCK_TIMEOUT_SECONDS", 300));
  const result = await drainQueueOnce(options);
  return { ...result, recovered };
}

export async function enqueueMaintenanceRun(idempotencyKey?: string): Promise<number | null> {
  return enqueueJob({
    queue: "maintenance",
    jobType: "maintenance.run",
    payload: {},
    priority: 8,
    maxAttempts: 2,
    idempotencyKey: idempotencyKey ?? null,
  });
}
