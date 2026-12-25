import { dbExec, dbOne, dbQuery, isDuplicateKeyError, parseJsonColumn, withTransaction, type DbExecutor } from "./db";
import { deriveOtp, hashOtp, newId, verifyOtpHash } from "./crypto";
import { ConfigurationError, envBool, isDevOrTest } from "./env";
import { consumeRateLimit } from "./rate-limit";
import { getNumberSetting, getSetting } from "./settings";
import { maskEmail, maskPhone, normalizeEmail, normalizePhone, sanitizeText } from "./phone";
import { BillingError, releaseReservedCredits, reserveCredits, settleReservedCredits } from "./billing";
import { emitWebhookEvent } from "./webhooks";
import { enqueueJob, JobPermanentError } from "./queue";
import { sendOtpEmail } from "./adapters/email";
import { sendSms } from "./adapters/sms";
import { fetchVoiceCallStatus, initiateVoiceCall } from "./adapters/voice";

export const OTP_SERVICES = ["email_otp", "sms_otp", "calling_otp"] as const;
export type OtpServiceId = (typeof OTP_SERVICES)[number];

export class OtpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "OtpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const CHANNELS: Record<OtpServiceId, "email" | "sms" | "calling"> = {
  email_otp: "email",
  sms_otp: "sms",
  calling_otp: "calling",
};

const CHANNEL_QUEUES = { email: "email", sms: "sms", calling: "voice" } as const;
const CHANNEL_JOB_TYPES = { email: "otp.email.send", sms: "otp.sms.send", calling: "otp.calling.send" } as const;

interface OtpRequestRow {
  id: string;
  user_id: string;
  project_id: string | null;
  service_id: OtpServiceId;
  channel: "email" | "sms" | "calling";
  recipient: string;
  purpose: string | null;
  code_hash: string;
  code_nonce: number;
  status: string;
  attempts: number;
  max_attempts: number;
  resend_count: number;
  expires_at: Date;
  resend_available_at: Date;
  last_sent_at: Date | null;
  provider_request_id: string | null;
  provider_status: string | null;
  idempotency_key: string | null;
  metadata: unknown;
  error_code: string | null;
  error_message: string | null;
  reserved_credits: number;
  verified_at: Date | null;
  consumed_at: Date | null;
  billed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

function exOf(conn: unknown): DbExecutor {
  return conn as DbExecutor;
}

function isOtpService(value: string): value is OtpServiceId {
  return (OTP_SERVICES as readonly string[]).includes(value);
}

function maskedRecipient(channel: string, recipient: string): string {
  return channel === "email" ? maskEmail(recipient) : maskPhone(recipient);
}

function exposeDevCode(): boolean {
  return envBool("DEV_EXPOSE_OTP", false) && isDevOrTest();
}

function metadataObject(value: unknown): Record<string, unknown> {
  const parsed = parseJsonColumn<unknown>(value, {});
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}

function requestDigits(row: { metadata?: unknown }): number {
  const raw = Number(metadataObject(row.metadata)._digits ?? 6);
  return Math.min(8, Math.max(4, Number.isFinite(raw) ? Math.round(raw) : 6));
}

function requestLanguage(row: { metadata?: unknown }): "en" | "bn" {
  return metadataObject(row.metadata)._language === "bn" ? "bn" : "en";
}

/* ───────────────────────── Public shapes ───────────────────────── */

export function publicOtpRequest(row: OtpRequestRow) {
  return {
    id: row.id,
    serviceId: row.service_id,
    channel: row.channel,
    projectId: row.project_id,
    recipientMasked: maskedRecipient(row.channel, row.recipient),
    purpose: row.purpose,
    status: row.status,
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    resendCount: Number(row.resend_count),
    expiresAt: row.expires_at,
    resendAvailableAt: row.resend_available_at,
    lastSentAt: row.last_sent_at,
    providerStatus: row.provider_status,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    billed: Boolean(row.billed_at),
    billedAt: row.billed_at,
    creditsCharged: row.billed_at ? 1 : 0,
    verifiedAt: row.verified_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface SendOtpInput {
  userId: string;
  projectId?: string | null;
  serviceId: string;
  recipient: string;
  purpose?: string | null;
  idempotencyKey?: string | null;
  metadata?: Record<string, unknown> | null;
  ip?: string | null;
  language?: "en" | "bn";
}

export type SendOtpResult = ReturnType<typeof serializeSendResult>;

function serializeSendResult(row: OtpRequestRow, input: { reused?: boolean; devCode?: string } = {}) {
  return {
    requestId: row.id,
    serviceId: row.service_id,
    channel: row.channel,
    projectId: row.project_id,
    recipientMasked: maskedRecipient(row.channel, row.recipient),
    status: row.status,
    expiresAt: row.expires_at,
    expiresInSeconds: Math.max(0, Math.ceil((new Date(row.expires_at).getTime() - Date.now()) / 1000)),
    resendAfterSeconds: Math.max(
      0,
      Math.ceil((new Date(row.resend_available_at).getTime() - Date.now()) / 1000),
    ),
    reused: Boolean(input.reused),
    ...(input.devCode ? { devCode: input.devCode } : {}),
  };
}

function devCodeFor(row: OtpRequestRow): string | undefined {
  if (!exposeDevCode()) return undefined;
  if (!["queued", "pending", "sent", "delivered"].includes(row.status)) return undefined;
  if (row.verified_at || new Date(row.expires_at).getTime() <= Date.now()) return undefined;
  return deriveOtp(row.id, Number(row.code_nonce), requestDigits(row));
}

/* ───────────────────────── Rate limits & project guard ───────────────────────── */

async function enforceLimit(scope: string, subject: string, limit: number, windowSeconds: number): Promise<void> {
  const rl = await consumeRateLimit(scope, subject, Math.max(1, Math.round(limit)), windowSeconds);
  if (!rl.allowed) {
    throw new OtpError(429, "RATE_LIMITED", "Too many OTP requests. Please wait and try again.", {
      retryAfterSeconds: rl.retryAfterSeconds,
    });
  }
}

async function consumeSendLimits(userId: string, projectId: string | null, serviceId: OtpServiceId, recipient: string, ip?: string | null): Promise<void> {
  const perMinute = await getNumberSetting("rate_limit.otp_send_per_minute", 30);
  await enforceLimit("otp_send_user", `${userId}:${serviceId}`, perMinute, 60);
  if (projectId) {
    const projectPerMinute = await getNumberSetting("rate_limit.otp_project_per_minute", 60);
    await enforceLimit("otp_send_project", `${projectId}:${serviceId}`, projectPerMinute, 60);
  }
  const perRecipientHour = await getNumberSetting("rate_limit.otp_recipient_per_hour", 10);
  await enforceLimit("otp_recipient", `${serviceId}:${recipient}`, perRecipientHour, 3600);
  if (ip) await enforceLimit("otp_send_ip", `${ip}:${serviceId}`, Math.max(perMinute * 4, 60), 60);
}

async function assertProjectForOtp(userId: string, projectId: string | null | undefined): Promise<string | null> {
  if (!projectId) return null;
  const project = await dbOne<{ id: string }>(
    "SELECT id FROM projects WHERE id = ? AND user_id = ? AND deleted_at IS NULL AND status = 'active' LIMIT 1",
    [projectId, userId],
  );
  if (!project) throw new OtpError(404, "PROJECT_NOT_FOUND", "Project not found or inactive.");
  return project.id;
}

async function getOwnedRequest(userId: string, requestId: string, executor?: DbExecutor): Promise<OtpRequestRow | null> {
  return dbOne<OtpRequestRow>(
    "SELECT * FROM otp_requests WHERE id = ? AND user_id = ? LIMIT 1",
    [requestId, userId],
    executor,
  );
}

/* ───────────────────────── Sending ───────────────────────── */

async function replayIdempotentSend(userId: string, existing: OtpRequestRow, expected: { serviceId: OtpServiceId; recipient: string; projectId: string | null }): Promise<SendOtpResult> {
  if (existing.service_id !== expected.serviceId || existing.recipient !== expected.recipient || (existing.project_id ?? null) !== expected.projectId) {
    throw new OtpError(409, "IDEMPOTENCY_CONFLICT", "This idempotency key was already used with different OTP parameters.");
  }
  return serializeSendResult(existing, { reused: true, devCode: devCodeFor(existing) });
}

export async function sendOtp(input: SendOtpInput): Promise<SendOtpResult> {
  if (!isOtpService(input.serviceId)) throw new OtpError(400, "INVALID_SERVICE", "serviceId must be email_otp, sms_otp or calling_otp.");
  const serviceId = input.serviceId;
  const channel = CHANNELS[serviceId];
  const recipientRaw = String(input.recipient ?? "").trim();
  const recipient = channel === "email" ? normalizeEmail(recipientRaw) : normalizePhone(recipientRaw);
  if (!recipient) {
    throw new OtpError(400, "INVALID_RECIPIENT", channel === "email" ? "Enter a valid recipient email address." : "Enter a valid recipient mobile number (Bangladesh +880 is supported by default).");
  }
  const projectId = await assertProjectForOtp(input.userId, input.projectId);
  const purpose = input.purpose ? sanitizeText(String(input.purpose), 120) || null : null;
  const idempotencyKey = input.idempotencyKey ? String(input.idempotencyKey).trim().slice(0, 191) : null;
  if (input.idempotencyKey && !idempotencyKey) throw new OtpError(400, "INVALID_IDEMPOTENCY_KEY", "Idempotency key is invalid.");

  if (idempotencyKey) {
    const existing = await dbOne<OtpRequestRow>("SELECT * FROM otp_requests WHERE user_id = ? AND idempotency_key = ? LIMIT 1 FOR UPDATE", [input.userId, idempotencyKey]);
    if (existing) return replayIdempotentSend(input.userId, existing, { serviceId, recipient, projectId });
  }

  await consumeSendLimits(input.userId, projectId, serviceId, recipient, input.ip ?? null);

  const ttl = Math.max(60, Math.round(await getNumberSetting("otp.ttl_seconds", 600)));
  const cooldown = Math.max(10, Math.round(await getNumberSetting("otp.resend_cooldown_seconds", 60)));
  const maxAttempts = Math.max(1, Math.min(20, Math.round(await getNumberSetting("otp.max_attempts", 5))));
  const digits = Math.min(8, Math.max(4, Math.round(await getNumberSetting("otp.code_length", 6))));
  const language: "en" | "bn" = input.language === "bn" ? "bn" : "en";
  const metadata = { ...(input.metadata && typeof input.metadata === "object" ? input.metadata : {}), _digits: digits, _language: language };
  const metadataJson = JSON.stringify(metadata);
  if (metadataJson.length > 4000) throw new OtpError(400, "METADATA_TOO_LARGE", "OTP metadata is too large.");

  const id = newId();
  const storedKey = idempotencyKey ?? `auto:${newId()}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttl * 1000);
  const resendAvailableAt = new Date(now.getTime() + cooldown * 1000);
  const code0 = deriveOtp(id, 0, digits);

  try {
    await withTransaction(async (conn) => {
      const ex = exOf(conn);
      await dbExec(
        `INSERT INTO otp_requests
           (id, user_id, project_id, service_id, channel, recipient, purpose, code_hash, code_nonce, status, attempts, max_attempts,
            resend_count, expires_at, resend_available_at, idempotency_key, metadata, reserved_credits)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'queued', 0, ?, 0, ?, ?, ?, CAST(? AS JSON), 0)`,
        [id, input.userId, projectId, serviceId, channel, recipient, purpose, hashOtp(id, 0, code0), maxAttempts, expiresAt, resendAvailableAt, storedKey, metadataJson],
        ex,
      );
      await reserveCredits(
        {
          userId: input.userId,
          serviceId,
          amount: 1,
          referenceType: "otp_request",
          referenceId: id,
          description: `Reserved 1 credit for ${serviceId} delivery`,
          idempotencyKey: `otp_reserve:${id}:0`,
        },
        ex,
      );
      await dbExec("UPDATE otp_requests SET reserved_credits = 1 WHERE id = ?", [id], ex);
      await enqueueJob(
        {
          queue: CHANNEL_QUEUES[channel],
          jobType: CHANNEL_JOB_TYPES[channel],
          payload: { requestId: id, nonce: 0 },
          priority: 3,
          maxAttempts: 3,
          idempotencyKey: `otp_send:${id}:0`,
          executor: ex,
        },
      );
    });
  } catch (error) {
    if (isDuplicateKeyError(error) && idempotencyKey) {
      const existing = await dbOne<OtpRequestRow>("SELECT * FROM otp_requests WHERE user_id = ? AND idempotency_key = ? LIMIT 1", [input.userId, idempotencyKey]);
      if (existing) return replayIdempotentSend(input.userId, existing, { serviceId, recipient, projectId });
    }
    throw error;
  }

  const created = await getOwnedRequest(input.userId, id);
  if (!created) throw new OtpError(500, "INTERNAL_ERROR", "OTP request could not be loaded after creation.");
  return serializeSendResult(created, { devCode: exposeDevCode() ? code0 : undefined });
}

export async function resendOtp(input: { userId: string; requestId: string; ip?: string | null }): Promise<SendOtpResult> {
  const requestId = String(input.requestId ?? "").trim();
  if (!requestId) throw new OtpError(400, "INVALID_REQUEST_ID", "requestId is required.");
  const row = await getOwnedRequest(input.userId, requestId);
  if (!row) throw new OtpError(404, "OTP_NOT_FOUND", "OTP request not found.");
  if (row.verified_at || row.status === "verified") throw new OtpError(409, "OTP_ALREADY_VERIFIED", "This verification code has already been used.");
  if (row.status === "expired" || new Date(row.expires_at).getTime() <= Date.now()) throw new OtpError(409, "OTP_EXPIRED", "This verification request has expired. Start a new verification request.");
  if (row.status === "cancelled") throw new OtpError(409, "OTP_CANCELLED", "This verification request was cancelled.");
  if (row.status === "sent" && !row.billed_at && row.provider_status === "initiated") {
    throw new OtpError(409, "OTP_IN_PROGRESS", "The verification call is already in progress. Please wait for it to finish.");
  }

  await consumeSendLimits(input.userId, row.project_id, row.service_id, row.recipient, input.ip ?? null);

  const ttl = Math.max(60, Math.round(await getNumberSetting("otp.ttl_seconds", 600)));
  const cooldown = Math.max(10, Math.round(await getNumberSetting("otp.resend_cooldown_seconds", 60)));
  const digits = requestDigits(row);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttl * 1000);
  const resendAvailableAt = new Date(now.getTime() + cooldown * 1000);

  const outcome = await withTransaction(async (conn) => {
    const ex = exOf(conn);
    const fresh = await dbOne<OtpRequestRow>("SELECT * FROM otp_requests WHERE id = ? AND user_id = ? FOR UPDATE", [requestId, input.userId], ex);
    if (!fresh) throw new OtpError(404, "OTP_NOT_FOUND", "OTP request not found.");
    if (fresh.verified_at || fresh.status === "verified") throw new OtpError(409, "OTP_ALREADY_VERIFIED", "This verification code has already been used.");
    const nowMs = Date.now();
    if (fresh.status === "expired" || new Date(fresh.expires_at).getTime() <= nowMs) throw new OtpError(409, "OTP_EXPIRED", "This verification request has expired. Start a new verification request.");
    if (fresh.status === "cancelled") throw new OtpError(409, "OTP_CANCELLED", "This verification request was cancelled.");
    if (fresh.status === "sent" && !fresh.billed_at && fresh.provider_status === "initiated") {
      throw new OtpError(409, "OTP_IN_PROGRESS", "The verification call is already in progress. Please wait for it to finish.");
    }
    const waitMs = new Date(fresh.resend_available_at).getTime() - nowMs;
    if (waitMs > 0) {
      throw new OtpError(429, "OTP_COOLDOWN", "Please wait before resending this verification code.", {
        retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)),
      });
    }

    const newNonce = Number(fresh.code_nonce) + 1;
    const newCode = deriveOtp(fresh.id, newNonce, digits);
    const outstanding = !fresh.billed_at && Number(fresh.reserved_credits) > 0;
    if (!outstanding) {
      try {
        await reserveCredits(
          {
            userId: fresh.user_id,
            serviceId: fresh.service_id,
            amount: 1,
            referenceType: "otp_request",
            referenceId: fresh.id,
            description: `Reserved 1 credit for ${fresh.service_id} resend`,
            idempotencyKey: `otp_reserve:${fresh.id}:${newNonce}`,
          },
          ex,
        );
      } catch (error) {
        if (error instanceof BillingError) throw new OtpError(error.status, error.code, error.message);
        throw error;
      }
    }

    await dbExec(
      `UPDATE otp_requests
       SET code_hash = ?, code_nonce = ?, status = 'queued', attempts = 0, resend_count = resend_count + 1,
           expires_at = ?, resend_available_at = ?, last_sent_at = NULL, provider_request_id = NULL,
           provider_status = NULL, error_code = NULL, error_message = NULL, reserved_credits = 1,
           verified_at = NULL, consumed_at = NULL, billed_at = NULL
       WHERE id = ?`,
      [hashOtp(fresh.id, newNonce, newCode), newNonce, expiresAt, resendAvailableAt, fresh.id],
      ex,
    );
    await enqueueJob(
      {
        queue: CHANNEL_QUEUES[fresh.channel],
        jobType: CHANNEL_JOB_TYPES[fresh.channel],
        payload: { requestId: fresh.id, nonce: newNonce },
        priority: 3,
        maxAttempts: 3,
        idempotencyKey: `otp_send:${fresh.id}:${newNonce}`,
        executor: ex,
      },
    );
    return { nonce: newNonce, code: newCode };
  });

  const updated = await getOwnedRequest(input.userId, requestId);
  if (!updated) throw new OtpError(500, "INTERNAL_ERROR", "OTP request could not be loaded after resend.");
  return serializeSendResult(updated, { devCode: exposeDevCode() ? outcome.code : undefined });
}

/* ───────────────────────── Verification ───────────────────────── */

export async function verifyOtp(input: { userId: string; requestId: string; code: string; ip?: string | null }): Promise<{
  verified: true;
  requestId: string;
  serviceId: OtpServiceId;
  verifiedAt: Date;
}> {
  const requestId = String(input.requestId ?? "").trim();
  const code = String(input.code ?? "").replace(/\s+/g, "");
  if (!requestId || !/^\d{4,8}$/.test(code)) throw new OtpError(400, "INVALID_INPUT", "Enter the verification code that was sent.");

  const verifyLimit = await getNumberSetting("rate_limit.otp_verify_per_minute", 30);
  await enforceLimit("otp_verify_user", input.userId, verifyLimit, 60);

  type Outcome =
    | { kind: "ok"; serviceId: OtpServiceId; verifiedAt: Date }
    | { kind: "invalid"; attemptsRemaining: number }
    | { kind: "locked" }
    | { kind: "expired" }
    | { kind: "not_ready" }
    | { kind: "failed" };

  const outcome = await withTransaction(async (conn): Promise<Outcome> => {
    const ex = exOf(conn);
    const fresh = await dbOne<OtpRequestRow>("SELECT * FROM otp_requests WHERE id = ? AND user_id = ? FOR UPDATE", [requestId, input.userId], ex);
    if (!fresh) throw new OtpError(404, "OTP_NOT_FOUND", "OTP request not found.");
    if (fresh.verified_at || fresh.status === "verified") throw new OtpError(409, "OTP_ALREADY_VERIFIED", "This verification code has already been used.");
    if (fresh.status === "cancelled") throw new OtpError(409, "OTP_CANCELLED", "This verification request was cancelled.");

    const now = new Date();
    if (fresh.status === "expired" || new Date(fresh.expires_at).getTime() <= now.getTime()) {
      if (fresh.status !== "expired") {
        const reserved = Number(fresh.reserved_credits);
        if (reserved > 0 && !fresh.billed_at) {
          await releaseReservedCredits(
            { userId: fresh.user_id, serviceId: fresh.service_id, amount: reserved, referenceType: "otp_request", referenceId: fresh.id, description: "Released unused OTP reservation after expiry" },
            ex,
          );
        }
        await dbExec(
          "UPDATE otp_requests SET status = 'expired', reserved_credits = 0, error_code = 'OTP_EXPIRED', error_message = 'Verification code expired before use' WHERE id = ?",
          [fresh.id],
          ex,
        );
        await emitOtpFailedWebhook(fresh, "OTP_EXPIRED", ex);
      }
      return { kind: "expired" };
    }

    if (fresh.status === "failed") return { kind: "failed" };
    if (!["sent", "delivered"].includes(fresh.status) || !fresh.billed_at) return { kind: "not_ready" };
    if (fresh.channel === "calling" && fresh.status !== "delivered") return { kind: "not_ready" };

    const maxAttempts = Number(fresh.max_attempts);
    const attempts = Number(fresh.attempts);
    if (attempts >= maxAttempts) return { kind: "locked" };

    const matches = verifyOtpHash(fresh.id, Number(fresh.code_nonce), code, fresh.code_hash);
    const attemptNo = attempts + 1;
    if (!matches) {
      await dbExec("UPDATE otp_requests SET attempts = ? WHERE id = ?", [attemptNo, fresh.id], ex);
      await dbExec("INSERT INTO otp_attempts (otp_request_id, attempt_no, success, ip_address) VALUES (?, ?, 0, ?)", [fresh.id, attemptNo, input.ip ?? null], ex);
      return { kind: "invalid", attemptsRemaining: Math.max(0, maxAttempts - attemptNo) };
    }

    await dbExec("UPDATE otp_requests SET attempts = ?, status = 'verified', verified_at = NOW(3), consumed_at = NOW(3) WHERE id = ?", [attemptNo, fresh.id], ex);
    await dbExec("INSERT INTO otp_attempts (otp_request_id, attempt_no, success, ip_address) VALUES (?, ?, 1, ?)", [fresh.id, attemptNo, input.ip ?? null], ex);
    const verifiedAt = new Date();
    await emitWebhookEvent({
      userId: fresh.user_id,
      projectId: fresh.project_id,
      eventType: "otp.verified",
      data: {
        requestId: fresh.id,
        serviceId: fresh.service_id,
        channel: fresh.channel,
        verifiedAt: verifiedAt.toISOString(),
      },
      executor: ex,
    });
    return { kind: "ok", serviceId: fresh.service_id, verifiedAt };
  });

  if (outcome.kind === "invalid") {
    throw new OtpError(401, "OTP_INVALID", "The verification code is incorrect.", { attemptsRemaining: outcome.attemptsRemaining });
  }
  if (outcome.kind === "locked") throw new OtpError(429, "OTP_LOCKED", "Too many incorrect attempts. Request a new verification code.");
  if (outcome.kind === "expired") throw new OtpError(401, "OTP_EXPIRED", "This verification code has expired. Start a new verification request.");
  if (outcome.kind === "not_ready") throw new OtpError(409, "OTP_NOT_READY", "The verification code is still being delivered. Please wait and try again.");
  if (outcome.kind === "failed") throw new OtpError(409, "OTP_UNAVAILABLE", "This verification request could not be delivered. Request a new code.");
  return { verified: true, requestId, serviceId: outcome.serviceId, verifiedAt: outcome.verifiedAt };
}

/* ───────────────────────── Listing / details ───────────────────────── */

export async function getOtpRequestForUser(userId: string, requestId: string) {
  const row = await getOwnedRequest(userId, requestId);
  if (!row) throw new OtpError(404, "OTP_NOT_FOUND", "OTP request not found.");
  const attempts = await dbQuery<any>(
    "SELECT attempt_no, success, ip_address, created_at FROM otp_attempts WHERE otp_request_id = ? ORDER BY id ASC LIMIT 50",
    [row.id],
  );
  return { ...publicOtpRequest(row), verificationAttempts: attempts.map((a) => ({ attemptNo: Number(a.attempt_no), success: Boolean(a.success), createdAt: a.created_at })) };
}

export async function listOtpRequests(
  userId: string,
  filters: { serviceId?: string; status?: string; projectId?: string; search?: string; from?: string; to?: string; limit?: number; offset?: number } = {},
) {
  const limit = Math.min(100, Math.max(1, Math.round(filters.limit ?? 20)));
  const offset = Math.max(0, Math.round(filters.offset ?? 0));
  const where = ["user_id = ?"];
  const params: unknown[] = [userId];
  if (filters.serviceId) {
    if (!isOtpService(filters.serviceId)) throw new OtpError(400, "INVALID_SERVICE", "Unknown OTP service.");
    where.push("service_id = ?");
    params.push(filters.serviceId);
  }
  if (filters.status) {
    where.push("status = ?");
    params.push(String(filters.status).slice(0, 20));
  }
  if (filters.projectId) {
    where.push("project_id = ?");
    params.push(filters.projectId);
  }
  if (filters.search) {
    const term = `%${String(filters.search).slice(0, 80).replace(/[%_]/g, "")}%`;
    where.push("(id LIKE ? OR purpose LIKE ?)");
    params.push(term, term);
  }
  if (filters.from) {
    where.push("created_at >= ?");
    params.push(filters.from);
  }
  if (filters.to) {
    where.push("created_at <= ?");
    params.push(filters.to);
  }
  const rows = await dbQuery<OtpRequestRow>(
    `SELECT * FROM otp_requests WHERE ${where.join(" AND ")} ORDER BY created_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const totalRows = await dbQuery<{ total: number }>(`SELECT COUNT(*) AS total FROM otp_requests WHERE ${where.join(" AND ")}`, params);
  return { items: rows.map(publicOtpRequest), total: Number(totalRows[0]?.total ?? 0), limit, offset };
}

/* ───────────────────────── Worker internals ───────────────────────── */

async function insertProviderLog(
  ex: DbExecutor,
  row: OtpRequestRow,
  input: {
    status: string;
    provider: string;
    providerMessageId?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    subject?: string | null;
    rawStatus?: string | null;
    durationSeconds?: number;
    billable?: boolean;
    providerCost?: number | null;
    voiceCallId?: string;
    callStatus?: string;
    updateVoiceCallId?: string | null;
  },
): Promise<void> {
  const masked = maskedRecipient(row.channel, row.recipient);
  if (row.channel === "email") {
    await dbExec(
      `INSERT INTO email_logs (otp_request_id, user_id, project_id, recipient_masked, subject, provider, provider_message_id, status, error_code, error_message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.user_id, row.project_id, masked, input.subject?.slice(0, 255) ?? "Your AVA OTP verification code", input.provider, input.providerMessageId ?? null, input.status, input.errorCode ?? null, input.errorMessage?.slice(0, 500) ?? null],
      ex,
    );
    return;
  }
  if (row.channel === "sms") {
    await dbExec(
      `INSERT INTO sms_logs (otp_request_id, user_id, project_id, recipient_masked, provider, provider_message_id, status, error_code, error_message, segments)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [row.id, row.user_id, row.project_id, masked, input.provider, input.providerMessageId ?? null, input.status, input.errorCode ?? null, input.errorMessage?.slice(0, 500) ?? null],
      ex,
    );
    return;
  }
  const maskedPhone = maskPhone(row.recipient);
  if (input.updateVoiceCallId) {
    await dbExec(
      `UPDATE voice_call_logs
       SET status = ?, provider_call_id = COALESCE(?, provider_call_id), duration_seconds = ?, billable = ?, provider_cost = ?,
           error_code = ?, error_message = ?, provider_payload = CAST(? AS JSON), ended_at = NOW(3), billed_at = CASE WHEN ? = 1 THEN NOW(3) ELSE billed_at END
       WHERE id = ? AND otp_request_id = ?`,
      [
        input.callStatus ?? input.status,
        input.providerMessageId ?? null,
        Math.max(0, Math.round(input.durationSeconds ?? 0)),
        input.billable ? 1 : 0,
        input.providerCost ?? null,
        input.errorCode ?? null,
        input.errorMessage?.slice(0, 500) ?? null,
        JSON.stringify({ status: input.rawStatus ?? input.status }),
        input.billable ? 1 : 0,
        input.updateVoiceCallId,
        row.id,
      ],
      ex,
    );
    return;
  }
  const voiceId = input.voiceCallId ?? newId();
  await dbExec(
    `INSERT INTO voice_call_logs
       (id, user_id, project_id, otp_request_id, call_type, recipient_masked, provider, provider_call_id, status, duration_seconds, billable, provider_cost, error_code, error_message, provider_payload, initiated_at, answered_at, ended_at, billed_at)
     VALUES (?, ?, ?, ?, 'calling_otp', ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), NOW(3), ?, ?, ?)`,
    [
      voiceId,
      row.user_id,
      row.project_id,
      row.id,
      maskedPhone,
      input.provider,
      input.providerMessageId ?? null,
      input.callStatus ?? input.status,
      Math.max(0, Math.round(input.durationSeconds ?? 0)),
      input.billable ? 1 : 0,
      input.providerCost ?? null,
      input.errorCode ?? null,
      input.errorMessage?.slice(0, 500) ?? null,
      JSON.stringify({ status: input.rawStatus ?? input.status }),
      input.callStatus === "completed" || input.billable ? new Date() : null,
      input.callStatus === "completed" || input.billable ? new Date() : null,
      input.billable ? new Date() : null,
    ],
    ex,
  );
}

async function emitOtpFailedWebhook(row: Pick<OtpRequestRow, "id" | "user_id" | "project_id" | "service_id" | "channel" | "recipient">, errorCode: string, executor: DbExecutor, message?: string | null): Promise<void> {
  await emitWebhookEvent({
    userId: row.user_id,
    projectId: row.project_id,
    eventType: "otp.failed",
    data: {
      requestId: row.id,
      serviceId: row.service_id,
      channel: row.channel,
      recipientMasked: maskedRecipient(row.channel, row.recipient),
      errorCode,
      ...(message ? { errorMessage: message.slice(0, 300) } : {}),
    },
    executor,
  });
}

/** Marks an accepted provider submission as billable and records usage exactly once per nonce. */
async function settleOtpAccepted(
  requestId: string,
  nonce: number,
  info: {
    delivered: boolean;
    provider: string;
    providerRequestId: string | null;
    providerStatus: string;
    durationSeconds?: number;
    providerCost?: number | null;
    voiceCallId?: string | null;
    rawStatus?: string | null;
    subject?: string | null;
  },
): Promise<boolean> {
  return withTransaction(async (conn) => {
    const ex = exOf(conn);
    const fresh = await dbOne<OtpRequestRow>("SELECT * FROM otp_requests WHERE id = ? FOR UPDATE", [requestId], ex);
    if (!fresh) return false;
    if (Number(fresh.code_nonce) !== nonce || fresh.billed_at) return false;
    if (fresh.verified_at || ["verified", "expired", "cancelled"].includes(fresh.status)) return false;
    if (!["queued", "pending", "sent", "failed"].includes(fresh.status) && !(fresh.status === "delivered")) return false;
    const reservedAmount = Math.max(1, Number(fresh.reserved_credits));

    await settleReservedCredits(
      {
        userId: fresh.user_id,
        serviceId: fresh.service_id,
        reservedAmount,
        actualCredits: 1,
        quantity: 1,
        unit: "otp",
        referenceType: "otp_request",
        referenceId: fresh.id,
        providerCost: info.providerCost ?? null,
        providerCurrency: "BDT",
        description: `${fresh.channel} OTP accepted by ${info.provider}`,
        idempotencyKey: `otp_settle:${fresh.id}:${nonce}`,
      },
      ex,
    );

    const status = info.delivered ? "delivered" : "sent";
    await dbExec(
      `UPDATE otp_requests
       SET status = ?, provider_request_id = ?, provider_status = ?, last_sent_at = NOW(3), billed_at = NOW(3),
           reserved_credits = 0, error_code = NULL, error_message = NULL
       WHERE id = ?`,
      [status, info.providerRequestId, info.providerStatus.slice(0, 80), fresh.id],
      ex,
    );

    if (fresh.channel === "calling") {
      if (info.voiceCallId) {
        await insertProviderLog(ex, { ...fresh, status }, {
          status: "completed",
          callStatus: "completed",
          provider: info.provider,
          providerMessageId: info.providerRequestId,
          rawStatus: info.rawStatus ?? "completed",
          durationSeconds: info.durationSeconds ?? 0,
          billable: true,
          providerCost: info.providerCost ?? null,
          updateVoiceCallId: info.voiceCallId,
        });
      } else {
        await insertProviderLog(ex, { ...fresh, status }, {
          status: "completed",
          callStatus: "completed",
          provider: info.provider,
          providerMessageId: info.providerRequestId,
          rawStatus: info.rawStatus ?? "completed",
          durationSeconds: info.durationSeconds ?? 0,
          billable: true,
          providerCost: info.providerCost ?? null,
        });
      }
    } else {
      await insertProviderLog(ex, { ...fresh, status }, {
        status: fresh.channel === "email" ? (info.delivered ? "delivered" : "accepted") : info.delivered ? "delivered" : "submitted",
        provider: info.provider,
        providerMessageId: info.providerRequestId,
        rawStatus: info.rawStatus ?? null,
        subject: info.subject ?? null,
      });
    }

    const baseData = {
      requestId: fresh.id,
      serviceId: fresh.service_id,
      channel: fresh.channel,
      recipientMasked: maskedRecipient(fresh.channel, fresh.recipient),
      providerStatus: info.providerStatus,
      delivered: info.delivered,
    };
    await emitWebhookEvent({ userId: fresh.user_id, projectId: fresh.project_id, eventType: "otp.sent", data: baseData, executor: ex });
    if (info.delivered) {
      await emitWebhookEvent({
        userId: fresh.user_id,
        projectId: fresh.project_id,
        eventType: "otp.delivered",
        data: { ...baseData, deliveredAt: new Date().toISOString() },
        executor: ex,
      });
    }
    if (fresh.channel === "calling") {
      await emitWebhookEvent({
        userId: fresh.user_id,
        projectId: fresh.project_id,
        eventType: "call.completed",
        data: {
          callId: info.voiceCallId ?? null,
          callType: "calling_otp",
          referenceId: fresh.id,
          durationSeconds: info.durationSeconds ?? 0,
          billable: true,
        },
        executor: ex,
      });
    }
    return true;
  });
}

async function markOtpFailure(
  requestId: string,
  nonce: number,
  info: { errorCode: string; errorMessage: string; provider: string; providerRequestId?: string | null; providerStatus?: string | null; rawStatus?: string | null; voiceCallId?: string | null },
): Promise<boolean> {
  return withTransaction(async (conn) => {
    const ex = exOf(conn);
    const fresh = await dbOne<OtpRequestRow>("SELECT * FROM otp_requests WHERE id = ? FOR UPDATE", [requestId], ex);
    if (!fresh) return false;
    if (Number(fresh.code_nonce) !== nonce || fresh.billed_at || fresh.verified_at) return false;
    if (["verified", "expired", "cancelled"].includes(fresh.status)) return false;

    const reserved = Number(fresh.reserved_credits);
    if (reserved > 0) {
      await releaseReservedCredits(
        {
          userId: fresh.user_id,
          serviceId: fresh.service_id,
          amount: reserved,
          referenceType: "otp_request",
          referenceId: fresh.id,
          description: `Released reservation after failed ${fresh.service_id} delivery`,
        },
        ex,
      );
    }
    await dbExec(
      `UPDATE otp_requests
       SET status = 'failed', reserved_credits = 0, error_code = ?, error_message = ?,
           provider_request_id = COALESCE(?, provider_request_id), provider_status = ?
       WHERE id = ?`,
      [info.errorCode.slice(0, 80), info.errorMessage.slice(0, 500), info.providerRequestId ?? null, (info.providerStatus ?? "failed").slice(0, 80), fresh.id],
      ex,
    );
    await insertProviderLog(ex, fresh, {
      status: "failed",
      provider: info.provider,
      providerMessageId: info.providerRequestId ?? null,
      errorCode: info.errorCode,
      errorMessage: info.errorMessage,
      rawStatus: info.rawStatus ?? null,
      callStatus: info.providerStatus === "initiated" ? "initiated" : "failed",
      billable: false,
      ...(info.voiceCallId && fresh.channel === "calling" ? { updateVoiceCallId: info.voiceCallId } : {}),
    });
    await emitOtpFailedWebhook(fresh, info.errorCode, ex, info.errorMessage);
    return true;
  });
}

async function expireOtpByWorker(requestId: string, nonce?: number): Promise<void> {
  await withTransaction(async (conn) => {
    const ex = exOf(conn);
    const fresh = await dbOne<OtpRequestRow>("SELECT * FROM otp_requests WHERE id = ? FOR UPDATE", [requestId], ex);
    if (!fresh) return;
    if (nonce !== undefined && Number(fresh.code_nonce) !== nonce) return;
    if (fresh.verified_at || ["verified", "expired", "cancelled"].includes(fresh.status)) return;
    const reserved = Number(fresh.reserved_credits);
    if (reserved > 0 && !fresh.billed_at) {
      await releaseReservedCredits(
        { userId: fresh.user_id, serviceId: fresh.service_id, amount: reserved, referenceType: "otp_request", referenceId: fresh.id, description: "Released unused OTP reservation after expiry" },
        ex,
      );
    }
    await dbExec(
      "UPDATE otp_requests SET status = 'expired', reserved_credits = 0, error_code = 'OTP_EXPIRED', error_message = 'Verification code expired before use' WHERE id = ?",
      [fresh.id],
      ex,
    );
    await emitOtpFailedWebhook(fresh, "OTP_EXPIRED", ex, "Verification code expired before use");
  });
}

type PrepareResult = { action: "send" | "skip" | "reconcile"; row?: OtpRequestRow };

/** Atomically validates the nonce, expires stale requests, and re-reserves credits after retryable failures. */
async function prepareOtpSend(requestId: string, nonce: number): Promise<PrepareResult> {
  return withTransaction(async (conn) => {
    const ex = exOf(conn);
    const fresh = await dbOne<OtpRequestRow>("SELECT * FROM otp_requests WHERE id = ? FOR UPDATE", [requestId], ex);
    if (!fresh || Number(fresh.code_nonce) !== nonce) return { action: "skip" };
    if (fresh.verified_at || ["verified", "expired", "cancelled"].includes(fresh.status)) return { action: "skip" };
    if (fresh.billed_at) return { action: "skip" };
    if (new Date(fresh.expires_at).getTime() <= Date.now()) {
      const reserved = Number(fresh.reserved_credits);
      if (reserved > 0) {
        await releaseReservedCredits(
          { userId: fresh.user_id, serviceId: fresh.service_id, amount: reserved, referenceType: "otp_request", referenceId: fresh.id, description: "Released unused OTP reservation after expiry" },
          ex,
        );
      }
      await dbExec(
        "UPDATE otp_requests SET status = 'expired', reserved_credits = 0, error_code = 'OTP_EXPIRED', error_message = 'Verification code expired before use' WHERE id = ?",
        [fresh.id],
        ex,
      );
      await emitOtpFailedWebhook(fresh, "OTP_EXPIRED", ex, "Verification code expired before use");
      return { action: "skip" };
    }
    if (fresh.status === "sent" && fresh.channel === "calling" && fresh.provider_status === "initiated" && fresh.provider_request_id) {
      await enqueueJob({
        queue: "reconcile",
        jobType: "otp.reconcile_call",
        payload: { requestId: fresh.id, nonce, attempt: 0 },
        priority: 4,
        maxAttempts: 5,
        idempotencyKey: `otp_reconcile:${fresh.id}:${nonce}:0`,
        executor: ex,
      });
      return { action: "reconcile", row: fresh };
    }
    if (["sent", "delivered"].includes(fresh.status)) return { action: "skip" };

    let reserved = Number(fresh.reserved_credits);
    if (reserved <= 0 || fresh.status === "failed") {
      if (reserved <= 0) {
        try {
          await reserveCredits(
            {
              userId: fresh.user_id,
              serviceId: fresh.service_id,
              amount: 1,
              referenceType: "otp_request",
              referenceId: fresh.id,
              description: `Reserved 1 credit for ${fresh.service_id} delivery attempt`,
              idempotencyKey: `otp_reserve:${fresh.id}:${nonce}`,
            },
            ex,
          );
        } catch (error) {
          if (error instanceof BillingError) {
            await dbExec(
              "UPDATE otp_requests SET status = 'failed', error_code = ?, error_message = ?, provider_status = 'not_sent' WHERE id = ?",
              [error.code.slice(0, 80), error.message.slice(0, 500), fresh.id],
              ex,
            );
            await emitOtpFailedWebhook(fresh, error.code, ex, error.message);
            return { action: "skip" };
          }
          throw error;
        }
        reserved = 1;
      }
      await dbExec("UPDATE otp_requests SET status = 'queued', attempts = attempts, reserved_credits = ?, error_code = NULL, error_message = NULL WHERE id = ?", [reserved, fresh.id], ex);
      fresh.status = "queued";
      fresh.reserved_credits = reserved;
      fresh.error_code = null;
      fresh.error_message = null;
    }
    return { action: "send", row: fresh };
  });
}

function transientProviderCode(code?: string | null): boolean {
  if (!code) return false;
  return code === "PROVIDER_UNREACHABLE" || /^HTTP_5\d\d$/.test(code) || code === "TIMEOUT";
}

export async function processOtpSendJob(payload: { requestId?: string; nonce?: number }): Promise<{ requestId: string; outcome: string }> {
  const requestId = String(payload?.requestId ?? "");
  const nonce = Number(payload?.nonce ?? 0);
  if (!requestId || !Number.isInteger(nonce) || nonce < 0) throw new JobPermanentError("Invalid OTP job payload.");

  let prepared: PrepareResult;
  try {
    prepared = await prepareOtpSend(requestId, nonce);
  } catch (error) {
    if (error instanceof BillingError) throw new JobPermanentError(error.message);
    throw error;
  }
  if (prepared.action !== "send" || !prepared.row) return { requestId, outcome: prepared.action };
  const row = prepared.row;
  const digits = requestDigits(row);
  const code = deriveOtp(row.id, nonce, digits);
  const minutes = Math.max(1, Math.round((new Date(row.expires_at).getTime() - Date.now()) / 60000));

  if (row.channel === "email") {
    try {
      const result = await sendOtpEmail({ to: row.recipient, code, purpose: row.purpose, expiresInMinutes: minutes, requestId: row.id });
      if (!result.accepted) {
        await markOtpFailure(row.id, nonce, {
          errorCode: "PROVIDER_REJECTED",
          errorMessage: result.detail || "The email provider did not accept this recipient.",
          provider: result.provider,
          providerStatus: "rejected",
        });
        throw new JobPermanentError("Email provider rejected the OTP message.");
      }
      await settleOtpAccepted(row.id, nonce, {
        delivered: false,
        provider: result.provider,
        providerRequestId: result.messageId,
        providerStatus: "accepted",
        rawStatus: "accepted",
      });
      return { requestId, outcome: "accepted" };
    } catch (error) {
      if (error instanceof JobPermanentError) throw error;
      const errorCode = error instanceof ConfigurationError ? "CONFIGURATION_REQUIRED" : "PROVIDER_SEND_FAILED";
      const message = error instanceof Error ? error.message : "Email delivery failed";
      await markOtpFailure(row.id, nonce, { errorCode, errorMessage: message, provider: "smtp", providerStatus: "failed" });
      if (error instanceof ConfigurationError) throw new JobPermanentError(message);
      throw error;
    }
  }

  if (row.channel === "sms") {
    const message = `AVA OTP: ${code} is your verification code${row.purpose ? ` for ${row.purpose}` : ""}. Valid for ${minutes} minutes. Never share this code with anyone.`;
    let failureMarked = false;
    try {
      const result = await sendSms({ to: row.recipient, message });
      if (!result.accepted) {
        const messageText = result.errorMessage || "The SMS provider rejected this message.";
        await markOtpFailure(row.id, nonce, {
          errorCode: result.errorCode || "PROVIDER_REJECTED",
          errorMessage: messageText,
          provider: result.provider,
          providerRequestId: result.providerMessageId,
          providerStatus: result.status,
          rawStatus: result.rawStatus ?? null,
        });
        failureMarked = true;
        if (transientProviderCode(result.errorCode)) throw new Error(messageText);
        throw new JobPermanentError(messageText);
      }
      await settleOtpAccepted(row.id, nonce, {
        delivered: result.delivered,
        provider: result.provider,
        providerRequestId: result.providerMessageId,
        providerStatus: result.status,
        rawStatus: result.rawStatus ?? null,
      });
      return { requestId, outcome: result.delivered ? "delivered" : "submitted" };
    } catch (error) {
      if (error instanceof JobPermanentError) throw error;
      const messageText = error instanceof Error ? error.message : "SMS delivery failed";
      if (!failureMarked) {
        await markOtpFailure(row.id, nonce, {
          errorCode: error instanceof ConfigurationError ? "CONFIGURATION_REQUIRED" : "PROVIDER_UNREACHABLE",
          errorMessage: messageText,
          provider: "bulksmsbd",
          providerStatus: "failed",
        });
      }
      if (error instanceof ConfigurationError) throw new JobPermanentError(messageText);
      throw error;
    }
  }

  // Calling OTP
  const language = requestLanguage(row);
  const template = await getSetting<string>(language === "bn" ? "voice.otp_script_bn" : "voice.otp_script_en", "Your AVA OTP verification code is {code}.");
  const script = String(template).replaceAll("{code}", code);
  try {
    const result = await initiateVoiceCall({
      to: row.recipient,
      callType: "calling_otp",
      otpCode: code,
      script,
      language,
      referenceId: row.id,
      audioAssetId: null,
      audioUrl: null,
    });
    if (result.status === "initiated" || result.status === "ringing") {
      const voiceCallId = newId();
      await withTransaction(async (conn) => {
        const ex = exOf(conn);
        const fresh = await dbOne<OtpRequestRow>("SELECT * FROM otp_requests WHERE id = ? FOR UPDATE", [row.id], ex);
        if (!fresh || Number(fresh.code_nonce) !== nonce || fresh.billed_at) return;
        await dbExec(
          "UPDATE otp_requests SET status = 'sent', provider_request_id = ?, provider_status = ?, last_sent_at = NOW(3) WHERE id = ?",
          [result.providerCallId, result.status, row.id],
          ex,
        );
        await insertProviderLog(ex, fresh, {
          status: "initiated",
          callStatus: "initiated",
          provider: result.provider,
          providerMessageId: result.providerCallId,
          rawStatus: result.rawStatus ?? result.status,
          billable: false,
          voiceCallId,
        });
        await enqueueJob({
          queue: "reconcile",
          jobType: "otp.reconcile_call",
          payload: { requestId: row.id, nonce, attempt: 0 },
          priority: 4,
          maxAttempts: 5,
          idempotencyKey: `otp_reconcile:${row.id}:${nonce}:0`,
          executor: ex,
        });
      });
      return { requestId, outcome: "initiated" };
    }
    if (result.status === "completed" && result.billable) {
      await settleOtpAccepted(row.id, nonce, {
        delivered: true,
        provider: result.provider,
        providerRequestId: result.providerCallId,
        providerStatus: result.status,
        rawStatus: result.rawStatus ?? null,
        durationSeconds: result.durationSeconds,
        providerCost: null,
      });
      return { requestId, outcome: "completed" };
    }
    const errorCode = `CALL_${String(result.status).toUpperCase()}`;
    const message = result.errorMessage || `Voice call did not complete (${result.status}).`;
    await markOtpFailure(row.id, nonce, {
      errorCode,
      errorMessage: message,
      provider: result.provider,
      providerRequestId: result.providerCallId,
      providerStatus: result.status,
      rawStatus: result.rawStatus ?? null,
    });
    throw new JobPermanentError(message);
  } catch (error) {
    if (error instanceof JobPermanentError) throw error;
    const message = error instanceof Error ? error.message : "Voice call could not be initiated.";
    await markOtpFailure(row.id, nonce, { errorCode: error instanceof ConfigurationError ? "CONFIGURATION_REQUIRED" : "PROVIDER_SEND_FAILED", errorMessage: message, provider: "voice", providerStatus: "failed" });
    if (error instanceof ConfigurationError) throw new JobPermanentError(message);
    throw error;
  }
}

export async function reconcileOtpCallJob(payload: { requestId?: string; nonce?: number; attempt?: number }): Promise<{ requestId: string; outcome: string }> {
  const requestId = String(payload?.requestId ?? "");
  const nonce = Number(payload?.nonce ?? 0);
  const attempt = Math.max(0, Math.floor(Number(payload?.attempt ?? 0)));
  if (!requestId || !Number.isInteger(nonce)) throw new JobPermanentError("Invalid call reconciliation payload.");
  const row = await dbOne<OtpRequestRow>("SELECT * FROM otp_requests WHERE id = ? LIMIT 1", [requestId]);
  if (!row) return { requestId, outcome: "missing" };
  if (Number(row.code_nonce) !== nonce) return { requestId, outcome: "stale" };
  if (row.billed_at) return { requestId, outcome: "already_billed" };
  if (row.verified_at || ["verified", "expired", "cancelled"].includes(row.status) || !row.provider_request_id) return { requestId, outcome: "closed" };
  const log = await dbOne<any>("SELECT id, provider, provider_call_id FROM voice_call_logs WHERE otp_request_id = ? AND provider_call_id = ? ORDER BY created_at DESC LIMIT 1", [row.id, row.provider_request_id]);

  const provider = log?.provider ?? "mock";
  const callId = String(row.provider_request_id);
  let status: { status: string; durationSeconds: number; billable: boolean };
  try {
    status = await fetchVoiceCallStatus(provider, callId);
  } catch (error) {
    if (error instanceof ConfigurationError) throw new JobPermanentError(error.message);
    throw error;
  }

  if (status.status === "completed" && status.billable) {
    await settleOtpAccepted(row.id, nonce, {
      delivered: true,
      provider,
      providerRequestId: callId,
      providerStatus: "completed",
      rawStatus: "completed",
      durationSeconds: status.durationSeconds,
      voiceCallId: log?.id ?? null,
    });
    return { requestId, outcome: "completed" };
  }
  if (["completed", "failed", "no_answer", "busy", "rejected", "cancelled"].includes(status.status)) {
    await markOtpFailure(row.id, nonce, {
      errorCode: status.status === "completed" ? "CALL_NOT_BILLABLE" : `CALL_${status.status.toUpperCase()}`,
      errorMessage: `Voice call ended with status: ${status.status}`,
      provider,
      providerRequestId: callId,
      providerStatus: status.status,
      voiceCallId: log?.id ?? null,
    });
    return { requestId, outcome: status.status };
  }

  if (attempt >= 29) {
    await markOtpFailure(row.id, nonce, {
      errorCode: "CALL_STATUS_TIMEOUT",
      errorMessage: "Call status could not be confirmed in time.",
      provider,
      providerRequestId: callId,
      providerStatus: "unknown",
      voiceCallId: log?.id ?? null,
    });
    return { requestId, outcome: "timeout" };
  }
  await enqueueJob({
    queue: "reconcile",
    jobType: "otp.reconcile_call",
    payload: { requestId: row.id, nonce, attempt: attempt + 1 },
    priority: 4,
    maxAttempts: 3,
    idempotencyKey: `otp_reconcile:${row.id}:${nonce}:${attempt + 1}`,
    availableAt: new Date(Date.now() + 60_000),
  });
  return { requestId, outcome: "pending" };
}

/** Maintenance job: expires overdue OTP requests and releases any unused reservations. */
export async function expireStaleOtpRequests(limit = 200): Promise<{ expired: number }> {
  const lim = Math.min(500, Math.max(1, limit));
  const rows = await dbQuery<{ id: string }>(
    "SELECT id FROM otp_requests WHERE status IN ('queued','pending','sent','failed') AND expires_at <= NOW(3) ORDER BY expires_at ASC LIMIT ?",
    [lim],
  );
  let expired = 0;
  for (const r of rows) {
    const before = await dbOne<{ status: string }>("SELECT status FROM otp_requests WHERE id = ?", [r.id]);
    if (before && before.status !== "expired") {
      await expireOtpByWorker(r.id);
      expired += 1;
    }
  }
  return { expired };
}
