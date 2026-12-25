import { dbExec, dbOne, dbQuery, parseJsonColumn, withTransaction, type DbExecutor } from "./db";
import { decryptSecret, encryptSecret, generateToken, newId, safeEqualHex, signWebhookPayload } from "./crypto";
import { assertPublicHttpUrl } from "./phone";
import { enqueueJob } from "./queue";
import { writeAudit } from "./audit";
import type { SessionUser } from "./auth";

export class WebhookError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "WebhookError";
    this.status = status;
    this.code = code;
  }
}

export const WEBHOOK_EVENTS = [
  "otp.sent",
  "otp.delivered",
  "otp.failed",
  "otp.verified",
  "call.completed",
  "call.failed",
  "campaign.completed",
  "payment.success",
  "subscription.activated",
  "subscription.expired",
  "chatbot.message",
  "support.ticket.created",
  "support.ticket.resolved",
  "webhook.test",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];

function validateEvents(events: unknown): string[] {
  if (!Array.isArray(events) || events.length === 0) throw new WebhookError(400, "INVALID_EVENTS", "Choose at least one webhook event.");
  const clean = [...new Set(events.map(String))].filter((e) => (WEBHOOK_EVENTS as readonly string[]).includes(e));
  if (clean.length === 0) throw new WebhookError(400, "INVALID_EVENTS", "None of the selected webhook events are supported.");
  if (clean.length > WEBHOOK_EVENTS.length) throw new WebhookError(400, "INVALID_EVENTS", "Too many webhook events selected.");
  return clean;
}

async function validateUrl(url: string): Promise<string> {
  if (typeof url !== "string" || url.length > 1000) throw new WebhookError(400, "INVALID_URL", "Enter a valid HTTPS webhook URL.");
  try {
    const parsed = await assertPublicHttpUrl(url.trim(), { allowHttp: false });
    return parsed.toString();
  } catch (error) {
    throw new WebhookError(400, "INVALID_URL", `Webhook URL is not allowed: ${(error as Error).message}`);
  }
}

export async function createWebhookEndpoint(
  user: SessionUser,
  input: { url: string; description?: string | null; events: unknown; projectId?: string | null },
) {
  const url = await validateUrl(input.url);
  const events = validateEvents(input.events);
  if (input.projectId) {
    const project = await dbOne<{ id: string }>("SELECT id FROM projects WHERE id = ? AND user_id = ? AND deleted_at IS NULL", [input.projectId, user.id]);
    if (!project) throw new WebhookError(404, "PROJECT_NOT_FOUND", "Project not found.");
  }
  const secret = `whsec_${generateToken(24)}`;
  const id = newId();
  await dbExec(
    `INSERT INTO webhook_endpoints (id, user_id, project_id, url, description, secret_encrypted, secret_last_four, events, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), 'active')`,
    [id, user.id, input.projectId ?? null, url, input.description?.trim().slice(0, 255) || null, encryptSecret(secret), secret.slice(-4), JSON.stringify(events)],
  );
  await writeAudit({ actor: user, action: "webhook.created", entityType: "webhook_endpoint", entityId: id, metadata: { events } });
  const row = await dbOne<any>("SELECT id, user_id, project_id, url, description, secret_last_four, events, status, last_success_at, last_failure_at, created_at, updated_at FROM webhook_endpoints WHERE id = ?", [id]);
  return { endpoint: row, secret };
}

export async function listWebhookEndpoints(userId: string) {
  const rows = await dbQuery<any>(
    `SELECT id, user_id, project_id, url, description, secret_last_four, events, status, last_success_at, last_failure_at, created_at, updated_at
     FROM webhook_endpoints WHERE user_id = ? ORDER BY created_at DESC`,
    [userId],
  );
  return rows.map((r) => ({ ...r, events: parseJsonColumn<string[]>(r.events, []) }));
}

export async function updateWebhookEndpoint(
  user: SessionUser,
  endpointId: string,
  patch: { url?: string; description?: string | null; events?: unknown; status?: string; projectId?: string | null },
) {
  const existing = await dbOne<any>("SELECT * FROM webhook_endpoints WHERE id = ? AND user_id = ?", [endpointId, user.id]);
  if (!existing) throw new WebhookError(404, "WEBHOOK_NOT_FOUND", "Webhook endpoint not found.");
  const sets: string[] = [];
  const params: unknown[] = [];
  if (patch.url !== undefined) {
    sets.push("url = ?");
    params.push(await validateUrl(patch.url));
  }
  if (patch.description !== undefined) {
    sets.push("description = ?");
    params.push(patch.description ? patch.description.trim().slice(0, 255) : null);
  }
  if (patch.events !== undefined) {
    sets.push("events = CAST(? AS JSON)");
    params.push(JSON.stringify(validateEvents(patch.events)));
  }
  if (patch.status !== undefined) {
    if (!["active", "disabled"].includes(patch.status)) throw new WebhookError(400, "INVALID_STATUS", "Webhook status must be active or disabled.");
    sets.push("status = ?");
    params.push(patch.status);
  }
  if (patch.projectId !== undefined) {
    if (patch.projectId) {
      const project = await dbOne<{ id: string }>("SELECT id FROM projects WHERE id = ? AND user_id = ? AND deleted_at IS NULL", [patch.projectId, user.id]);
      if (!project) throw new WebhookError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    sets.push("project_id = ?");
    params.push(patch.projectId || null);
  }
  if (sets.length > 0) {
    params.push(endpointId, user.id);
    await dbExec(`UPDATE webhook_endpoints SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`, params);
  }
  await writeAudit({ actor: user, action: "webhook.updated", entityType: "webhook_endpoint", entityId: endpointId, metadata: { fields: sets.map((s) => s.split(" =")[0]) } });
}

export async function rotateWebhookSecret(user: SessionUser, endpointId: string): Promise<{ secret: string }> {
  const existing = await dbOne<any>("SELECT id FROM webhook_endpoints WHERE id = ? AND user_id = ?", [endpointId, user.id]);
  if (!existing) throw new WebhookError(404, "WEBHOOK_NOT_FOUND", "Webhook endpoint not found.");
  const secret = `whsec_${generateToken(24)}`;
  await dbExec("UPDATE webhook_endpoints SET secret_encrypted = ?, secret_last_four = ? WHERE id = ? AND user_id = ?", [encryptSecret(secret), secret.slice(-4), endpointId, user.id]);
  await writeAudit({ actor: user, action: "webhook.secret_rotated", entityType: "webhook_endpoint", entityId: endpointId });
  return { secret };
}

export async function deleteWebhookEndpoint(user: SessionUser, endpointId: string): Promise<void> {
  const result = await dbExec("DELETE FROM webhook_endpoints WHERE id = ? AND user_id = ?", [endpointId, user.id]);
  if (result.affectedRows === 0) throw new WebhookError(404, "WEBHOOK_NOT_FOUND", "Webhook endpoint not found.");
  await writeAudit({ actor: user, action: "webhook.deleted", entityType: "webhook_endpoint", entityId: endpointId });
}

export async function listWebhookDeliveries(userId: string, filters: { endpointId?: string; limit?: number } = {}) {
  const limit = Math.min(100, Math.max(1, filters.limit ?? 30));
  const where = ["e.user_id = ?"];
  const params: unknown[] = [userId];
  if (filters.endpointId) {
    where.push("d.endpoint_id = ?");
    params.push(filters.endpointId);
  }
  return dbQuery<any>(
    `SELECT d.id, d.endpoint_id, d.event_id, d.event_type, d.status, d.attempts, d.response_status, d.last_error,
            d.next_attempt_at, d.delivered_at, d.created_at, e.url
     FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d.endpoint_id
     WHERE ${where.join(" AND ")} ORDER BY d.created_at DESC LIMIT ${limit}`,
    params,
  );
}

async function createDelivery(
  endpoint: any,
  eventId: string,
  eventType: string,
  data: Record<string, unknown>,
  executor?: DbExecutor,
): Promise<string> {
  const deliveryId = newId();
  const payload = { id: eventId, type: eventType, createdAt: new Date().toISOString(), data };
  await dbExec(
    `INSERT IGNORE INTO webhook_deliveries (id, endpoint_id, event_id, event_type, payload, status)
     VALUES (?, ?, ?, ?, CAST(? AS JSON), 'pending')`,
    [deliveryId, endpoint.id, eventId, eventType, JSON.stringify(payload)],
    executor,
  );
  const stored = await dbOne<{ id: string }>("SELECT id FROM webhook_deliveries WHERE endpoint_id = ? AND event_id = ?", [endpoint.id, eventId], executor);
  const actualId = stored?.id ?? deliveryId;
  await enqueueJob({
    queue: "webhook",
    jobType: "webhook.deliver",
    payload: { deliveryId: actualId },
    maxAttempts: 5,
    idempotencyKey: `webhook:${actualId}`,
    executor,
  });
  return actualId;
}

/**
 * Emits an event to all active developer webhook endpoints subscribed to it.
 * If an executor is provided, deliveries and jobs are created in the caller's transaction.
 */
export async function emitWebhookEvent(input: {
  userId: string;
  projectId?: string | null;
  eventType: WebhookEventType;
  data: Record<string, unknown>;
  executor?: DbExecutor;
}): Promise<{ eventId: string; deliveries: number }> {
  const ex = input.executor;
  const endpoints = await dbQuery<any>(
    `SELECT id, user_id, project_id FROM webhook_endpoints
     WHERE user_id = ? AND status = 'active' AND JSON_CONTAINS(events, JSON_QUOTE(?))
       AND (project_id IS NULL OR project_id = ?)`,
    [input.userId, input.eventType, input.projectId ?? null],
    ex,
  );
  const eventId = newId();
  let deliveries = 0;
  for (const endpoint of endpoints) {
    await createDelivery(endpoint, eventId, input.eventType, input.data, ex);
    deliveries += 1;
  }
  return { eventId, deliveries };
}

export async function enqueueTestWebhook(userId: string, endpointId: string): Promise<{ eventId: string; deliveryId: string }> {
  const endpoint = await dbOne<any>("SELECT * FROM webhook_endpoints WHERE id = ? AND user_id = ?", [endpointId, userId]);
  if (!endpoint) throw new WebhookError(404, "WEBHOOK_NOT_FOUND", "Webhook endpoint not found.");
  const eventId = newId();
  const data = { message: "This is a test event from AVA OTP.", test: true };
  // Test events use the endpoint's configured events list exception: bypass event filter.
  const deliveryId = await createDelivery(endpoint, eventId, "webhook.test", data);
  return { eventId, deliveryId };
}

/**
 * Worker handler. Performs an at-least-once delivery with HMAC signature,
 * timestamped payload, manual redirect handling and SSRF-safe URL validation.
 */
export async function deliverWebhook(deliveryId: string): Promise<{ delivered: boolean; status: number | null; error?: string }> {
  const delivery = await dbOne<any>("SELECT * FROM webhook_deliveries WHERE id = ? LIMIT 1", [deliveryId]);
  if (!delivery) throw new WebhookError(404, "DELIVERY_NOT_FOUND", "Webhook delivery not found.");
  if (delivery.status === "success") return { delivered: true, status: delivery.response_status ?? 200 };
  const endpoint = await dbOne<any>("SELECT * FROM webhook_endpoints WHERE id = ? LIMIT 1", [delivery.endpoint_id]);
  if (!endpoint) throw new WebhookError(404, "WEBHOOK_NOT_FOUND", "Webhook endpoint no longer exists.");
  if (endpoint.status !== "active") {
    await dbExec("UPDATE webhook_deliveries SET status = 'failed', last_error = 'Endpoint is disabled', attempts = attempts + 1 WHERE id = ?", [deliveryId]);
    return { delivered: false, status: null, error: "Endpoint is disabled" };
  }

  const payload = typeof delivery.payload === "string" ? delivery.payload : JSON.stringify(delivery.payload);
  let target: URL;
  try {
    target = await assertPublicHttpUrl(endpoint.url, { allowHttp: false });
  } catch (error) {
    const message = `Blocked webhook target: ${(error as Error).message}`.slice(0, 500);
    await dbExec("UPDATE webhook_deliveries SET status = 'failed', last_error = ?, attempts = attempts + 1, next_attempt_at = NULL WHERE id = ?", [message, deliveryId]);
    return { delivered: false, status: null, error: message };
  }

  let secret: string;
  try {
    secret = decryptSecret(endpoint.secret_encrypted);
  } catch {
    const message = "Webhook secret could not be decrypted. Rotate the endpoint secret.";
    await dbExec("UPDATE webhook_deliveries SET status = 'failed', last_error = ?, attempts = attempts + 1 WHERE id = ?", [message, deliveryId]);
    throw new WebhookError(500, "SECRET_DECRYPT_FAILED", message);
  }
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signWebhookPayload(secret, timestamp, payload);
  const attemptNumber = Number(delivery.attempts) + 1;

  let responseStatus: number | null = null;
  let responseBody = "";
  let errorMessage: string | null = null;
  try {
    const response = await fetch(target.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "AVA-OTP-Webhooks/1.0",
        "X-AVA-Event": String(delivery.event_type),
        "X-AVA-Delivery": String(delivery.id),
        "X-AVA-Event-ID": String(delivery.event_id),
        "X-AVA-Timestamp": timestamp,
        "X-AVA-Signature": `sha256=${signature}`,
        "X-AVA-Attempt": String(attemptNumber),
      },
      body: payload,
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    responseStatus = response.status;
    responseBody = (await response.text().catch(() => "")).slice(0, 1000);
    if (response.status < 200 || response.status >= 300) errorMessage = `Endpoint returned HTTP ${response.status}`;
  } catch (error) {
    errorMessage = `Delivery failed: ${error instanceof Error ? error.message : "network error"}`.slice(0, 500);
  }

  if (!errorMessage) {
    await dbExec(
      "UPDATE webhook_deliveries SET status = 'success', attempts = ?, response_status = ?, response_body = ?, last_error = NULL, next_attempt_at = NULL, delivered_at = NOW(3) WHERE id = ?",
      [attemptNumber, responseStatus, responseBody, deliveryId],
    );
    await dbExec("UPDATE webhook_endpoints SET last_success_at = NOW(3) WHERE id = ?", [endpoint.id]);
    return { delivered: true, status: responseStatus };
  }

  const nextAttempt = new Date(Date.now() + Math.min(3600_000, 30_000 * 2 ** Math.max(0, attemptNumber - 1)));
  await dbExec(
    "UPDATE webhook_deliveries SET status = 'failed', attempts = ?, response_status = ?, response_body = ?, last_error = ?, next_attempt_at = ? WHERE id = ?",
    [attemptNumber, responseStatus, responseBody, errorMessage.slice(0, 500), nextAttempt, deliveryId],
  );
  await dbExec("UPDATE webhook_endpoints SET last_failure_at = NOW(3) WHERE id = ?", [endpoint.id]);
  throw new WebhookError(502, "WEBHOOK_DELIVERY_FAILED", errorMessage);
}

/** Constant-time helper for SDK/test receivers. */
export function verifyWebhookRequest(secret: string, headers: { timestamp: string; signature: string }, rawBody: string, toleranceSeconds = 300): boolean {
  const ts = Number(headers.timestamp);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > toleranceSeconds) return false;
  const expected = signWebhookPayload(secret, headers.timestamp, rawBody);
  return safeEqualHex(expected, headers.signature.replace(/^sha256=/, ""));
}
