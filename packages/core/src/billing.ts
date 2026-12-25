import { dbExec, dbOne, dbQuery, withTransaction, type DbExecutor } from "./db";
import { newId } from "./crypto";
import { getNumberSetting } from "./settings";
import { writeAudit } from "./audit";
import type { SessionUser } from "./auth";

export class BillingError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "BillingError";
    this.status = status;
    this.code = code;
  }
}

function asEx(conn: unknown): DbExecutor {
  return conn as DbExecutor;
}

const RATE_SETTING: Record<string, string> = {
  email_otp: "pricing.email_otp.rate_bdt",
  sms_otp: "pricing.sms_otp.rate_bdt",
  calling_otp: "pricing.calling_otp.rate_bdt",
  bulk_calling: "pricing.bulk_calling.rate_bdt",
};

const RATE_FALLBACK: Record<string, number> = {
  email_otp: 0.4,
  sms_otp: 0.4,
  calling_otp: 1,
  bulk_calling: 1,
};

/** Attributed BDT value per credit for reporting (not used to price packages). */
export async function getEffectiveRateBdt(serviceId: string): Promise<number | null> {
  const key = RATE_SETTING[serviceId];
  if (!key) return null;
  return getNumberSetting(key, RATE_FALLBACK[serviceId] ?? 1);
}

export async function getActiveSubscription(userId: string, serviceId: string, executor?: DbExecutor) {
  return dbOne<any>(
    `SELECT s.*, p.tier, p.name_en AS package_name, p.name_bn AS package_name_bn, d.duration_months,
            d.usage_limit, d.api_limit, d.rate_limit_per_minute, d.max_projects, d.max_concurrent_jobs, d.token_limit
     FROM subscriptions s
     JOIN packages p ON p.id = s.package_id
     JOIN package_durations d ON d.id = s.package_duration_id
     WHERE s.user_id = ? AND s.service_id = ? AND s.status = 'active' AND s.expires_at > NOW(3)
     ORDER BY s.expires_at DESC, s.created_at DESC LIMIT 1`,
    [userId, serviceId],
    executor,
  );
}

export interface Entitlement {
  serviceId: string;
  subscribed: boolean;
  subscription: any | null;
  balance: {
    creditsRemaining: number;
    creditsReserved: number;
    creditsUsed: number;
    expiresAt: Date | null;
    active: boolean;
  } | null;
  canUse: boolean;
  reason: string | null;
}

export async function getEntitlement(userId: string, serviceId: string, executor?: DbExecutor): Promise<Entitlement> {
  const subscription = await getActiveSubscription(userId, serviceId, executor);
  const bal = await dbOne<any>("SELECT * FROM service_balances WHERE user_id = ? AND service_id = ? LIMIT 1", [userId, serviceId], executor);
  const balance = bal
    ? {
        creditsRemaining: Number(bal.credits_remaining),
        creditsReserved: Number(bal.credits_reserved),
        creditsUsed: Number(bal.credits_used),
        expiresAt: bal.expires_at,
        active: Boolean(bal.expires_at && new Date(bal.expires_at).getTime() > Date.now()),
      }
    : null;
  let reason: string | null = null;
  let canUse = false;
  if (!subscription) reason = "SUBSCRIPTION_REQUIRED";
  else if (!balance) reason = "NO_BALANCE";
  else if (!balance.active) reason = "BALANCE_EXPIRED";
  else if (balance.creditsRemaining <= 0) reason = "INSUFFICIENT_CREDITS";
  else canUse = true;
  return {
    serviceId,
    subscribed: Boolean(subscription),
    subscription: subscription ?? null,
    balance,
    canUse,
    reason,
  };
}

export async function listEntitlements(userId: string): Promise<Entitlement[]> {
  const services = await dbQuery<{ id: string }>("SELECT id FROM services ORDER BY sort_order");
  const result: Entitlement[] = [];
  for (const service of services) result.push(await getEntitlement(userId, service.id));
  return result;
}

interface ReserveInput {
  userId: string;
  serviceId: string;
  amount?: number;
  referenceType: string;
  referenceId: string;
  description?: string;
  idempotencyKey?: string | null;
  subscriptionId?: string | null;
}

async function reserveInternal(input: ReserveInput, ex: DbExecutor) {
  const amount = input.amount ?? 1;
  if (!(amount > 0)) throw new BillingError(400, "INVALID_CREDITS", "Credit amount must be positive.");
  const result = await dbExec(
    `UPDATE service_balances sb
     SET sb.credits_remaining = sb.credits_remaining - ?, sb.credits_reserved = sb.credits_reserved + ?
     WHERE sb.user_id = ? AND sb.service_id = ? AND sb.credits_remaining >= ? AND sb.expires_at > NOW(3)
       AND EXISTS (
         SELECT 1 FROM subscriptions s
         WHERE s.user_id = sb.user_id AND s.service_id = sb.service_id AND s.status = 'active' AND s.expires_at > NOW(3)
       )`,
    [amount, amount, input.userId, input.serviceId, amount],
    ex,
  );
  if (result.affectedRows === 0) {
    const ent = await getEntitlement(input.userId, input.serviceId, ex);
    if (!ent.subscribed) {
      throw new BillingError(402, "SUBSCRIPTION_REQUIRED", "No active subscription exists for this service. Purchase or renew a package to continue.");
    }
    if (!ent.balance || !ent.balance.active) {
      throw new BillingError(402, "BALANCE_EXPIRED", "This service balance has expired. Renew the package to continue.");
    }
    throw new BillingError(402, "INSUFFICIENT_CREDITS", "Not enough credits are available for this service. Renew or upgrade the package.");
  }
  const bal = await dbOne<any>("SELECT credits_remaining, credits_reserved FROM service_balances WHERE user_id = ? AND service_id = ? FOR UPDATE", [input.userId, input.serviceId], ex);
  const balanceAfter = Number(bal?.credits_remaining ?? 0);
  await dbExec(
    `INSERT INTO credit_transactions (id, user_id, service_id, subscription_id, type, amount, balance_after, description, reference_type, reference_id, idempotency_key)
     VALUES (?, ?, ?, ?, 'reserve', ?, ?, ?, ?, ?, ?)`,
    [newId(), input.userId, input.serviceId, input.subscriptionId ?? null, -amount, balanceAfter, input.description ?? "Credits reserved", input.referenceType, input.referenceId, input.idempotencyKey ?? null],
    ex,
  );
  return { balanceAfter, reserved: amount };
}

export async function reserveCredits(input: ReserveInput, executor?: DbExecutor) {
  if (executor) return reserveInternal(input, executor);
  return withTransaction((conn) => reserveInternal(input, asEx(conn)));
}

interface ReleaseInput {
  userId: string;
  serviceId: string;
  amount: number;
  referenceType: string;
  referenceId: string;
  description?: string;
}

async function releaseInternal(input: ReleaseInput, ex: DbExecutor) {
  const bal = await dbOne<any>("SELECT credits_remaining, credits_reserved FROM service_balances WHERE user_id = ? AND service_id = ? FOR UPDATE", [input.userId, input.serviceId], ex);
  if (!bal) return { released: 0, balanceAfter: 0 };
  const reserved = Number(bal.credits_reserved);
  const remaining = Number(bal.credits_remaining);
  const release = Math.min(reserved, Math.max(0, input.amount));
  if (release <= 0) return { released: 0, balanceAfter: remaining };
  await dbExec("UPDATE service_balances SET credits_reserved = ?, credits_remaining = ? WHERE user_id = ? AND service_id = ?", [reserved - release, remaining + release, input.userId, input.serviceId], ex);
  await dbExec(
    `INSERT INTO credit_transactions (id, user_id, service_id, type, amount, balance_after, description, reference_type, reference_id)
     VALUES (?, ?, ?, 'release', ?, ?, ?, ?, ?)`,
    [newId(), input.userId, input.serviceId, release, remaining + release, input.description ?? "Reserved credits released", input.referenceType, input.referenceId],
    ex,
  );
  return { released: release, balanceAfter: remaining + release };
}

export async function releaseReservedCredits(input: ReleaseInput, executor?: DbExecutor) {
  if (executor) return releaseInternal(input, executor);
  return withTransaction((conn) => releaseInternal(input, asEx(conn)));
}

export interface SettleInput {
  userId: string;
  serviceId: string;
  reservedAmount: number;
  actualCredits: number;
  quantity: number;
  unit: "otp" | "call" | "token" | "message" | "request";
  referenceType: string;
  referenceId: string;
  providerCost?: number | null;
  providerCurrency?: string | null;
  description?: string;
  subscriptionId?: string | null;
  idempotencyKey?: string | null;
}

async function settleInternal(input: SettleInput, ex: DbExecutor) {
  const reservedAmount = Math.max(0, input.reservedAmount);
  const actualCredits = Math.max(0, input.actualCredits);
  const bal = await dbOne<any>("SELECT credits_remaining, credits_reserved, credits_used FROM service_balances WHERE user_id = ? AND service_id = ? FOR UPDATE", [input.userId, input.serviceId], ex);
  if (!bal) throw new BillingError(402, "NO_BALANCE", "No service balance exists for this service.");
  const before = Number(bal.credits_remaining);
  const reserved = Number(bal.credits_reserved);
  const usedTotal = Number(bal.credits_used);

  const reservedApplied = Math.min(reservedAmount, reserved);
  const release = Math.min(reservedApplied, Math.max(0, reservedAmount - actualCredits));
  const extra = Math.max(0, actualCredits - reservedAmount);
  const availableForExtra = before + release;
  const extraApplied = Math.min(extra, Math.max(0, availableForExtra));
  const charged = reservedApplied - Math.min(reservedApplied, release) + extraApplied;
  const newRemaining = Math.max(0, before + release - extraApplied);
  const newReserved = Math.max(0, reserved - reservedApplied);

  await dbExec(
    "UPDATE service_balances SET credits_remaining = ?, credits_reserved = ?, credits_used = ? WHERE user_id = ? AND service_id = ?",
    [newRemaining, newReserved, usedTotal + charged, input.userId, input.serviceId],
    ex,
  );

  let subscriptionId = input.subscriptionId ?? null;
  if (!subscriptionId) {
    const sub = await dbOne<{ id: string }>(
      "SELECT id FROM subscriptions WHERE user_id = ? AND service_id = ? AND status = 'active' AND expires_at > NOW(3) ORDER BY expires_at DESC LIMIT 1",
      [input.userId, input.serviceId],
      ex,
    );
    subscriptionId = sub?.id ?? null;
  }

  await dbExec(
    `INSERT INTO credit_transactions (id, user_id, service_id, subscription_id, type, amount, balance_after, description, reference_type, reference_id, idempotency_key)
     VALUES (?, ?, ?, ?, 'usage', ?, ?, ?, ?, ?, ?)`,
    [newId(), input.userId, input.serviceId, subscriptionId, newRemaining - before, newRemaining, input.description ?? "Service usage", input.referenceType, input.referenceId, input.idempotencyKey ?? null],
    ex,
  );

  const rateBdt = await getEffectiveRateBdt(input.serviceId);
  const revenue = rateBdt === null ? null : Math.round(charged * rateBdt * 10_000) / 10_000;
  const usageId = newId();
  await dbExec(
    `INSERT INTO usage_records (id, user_id, service_id, subscription_id, quantity, unit, credits_used, revenue_amount, provider_cost, currency, reference_type, reference_id, status, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', NOW(3))`,
    [
      usageId, input.userId, input.serviceId, subscriptionId, input.quantity, input.unit, charged,
      revenue, input.providerCost ?? null, input.providerCurrency ?? "BDT", input.referenceType, input.referenceId,
    ],
    ex,
  );

  return { creditsUsed: charged, balanceAfter: newRemaining, usageId };
}

export async function settleReservedCredits(input: SettleInput, executor?: DbExecutor) {
  if (executor) return settleInternal(input, executor);
  return withTransaction((conn) => settleInternal(input, asEx(conn)));
}

export async function expireSubscriptions(): Promise<{ expired: number }> {
  const result = await dbExec("UPDATE subscriptions SET status = 'expired' WHERE status = 'active' AND expires_at <= NOW(3)");
  return { expired: result.affectedRows };
}

export async function cancelSubscription(subscriptionId: string, userId: string, reason: string) {
  const sub = await dbOne<any>("SELECT * FROM subscriptions WHERE id = ? AND user_id = ? LIMIT 1", [subscriptionId, userId]);
  if (!sub) throw new BillingError(404, "SUBSCRIPTION_NOT_FOUND", "Subscription not found.");
  if (sub.status !== "active") throw new BillingError(409, "SUBSCRIPTION_NOT_ACTIVE", "Only active subscriptions can be cancelled.");
  await dbExec("UPDATE subscriptions SET status = 'cancelled', cancelled_at = NOW(3), cancel_reason = ? WHERE id = ? AND user_id = ?", [reason.slice(0, 255), subscriptionId, userId]);
}

/* ───────────────────────── Reporting queries ───────────────────────── */

export async function listCreditTransactions(userId: string, filters: { serviceId?: string; limit?: number; offset?: number } = {}) {
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  const offset = Math.max(0, filters.offset ?? 0);
  const where = ["user_id = ?"];
  const params: unknown[] = [userId];
  if (filters.serviceId) {
    where.push("service_id = ?");
    params.push(filters.serviceId);
  }
  const rows = await dbQuery<any>(`SELECT * FROM credit_transactions WHERE ${where.join(" AND ")} ORDER BY created_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, params);
  const totalRows = await dbQuery<{ total: number }>(`SELECT COUNT(*) AS total FROM credit_transactions WHERE ${where.join(" AND ")}`, params);
  return { rows, total: Number(totalRows[0]?.total ?? 0), limit, offset };
}

export async function listUsageRecords(userId: string, filters: { serviceId?: string; from?: string; to?: string; limit?: number; offset?: number } = {}) {
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  const offset = Math.max(0, filters.offset ?? 0);
  const where = ["user_id = ?"];
  const params: unknown[] = [userId];
  if (filters.serviceId) {
    where.push("service_id = ?");
    params.push(filters.serviceId);
  }
  if (filters.from) {
    where.push("occurred_at >= ?");
    params.push(filters.from);
  }
  if (filters.to) {
    where.push("occurred_at <= ?");
    params.push(filters.to);
  }
  const rows = await dbQuery<any>(`SELECT * FROM usage_records WHERE ${where.join(" AND ")} ORDER BY occurred_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, params);
  const totalRows = await dbQuery<{ total: number }>(`SELECT COUNT(*) AS total FROM usage_records WHERE ${where.join(" AND ")}`, params);
  return { rows, total: Number(totalRows[0]?.total ?? 0), limit, offset };
}

export async function listSubscriptions(userId: string, filters: { serviceId?: string; limit?: number } = {}) {
  const limit = Math.min(100, Math.max(1, filters.limit ?? 50));
  const params: unknown[] = [userId];
  let sql = `SELECT s.*, p.tier, p.name_en AS package_name, srv.name_en AS service_name, srv.name_bn AS service_name_bn, d.duration_months
             FROM subscriptions s
             JOIN packages p ON p.id = s.package_id
             JOIN services srv ON srv.id = s.service_id
             JOIN package_durations d ON d.id = s.package_duration_id
             WHERE s.user_id = ?`;
  if (filters.serviceId) {
    sql += " AND s.service_id = ?";
    params.push(filters.serviceId);
  }
  sql += ` ORDER BY s.created_at DESC LIMIT ${limit}`;
  return dbQuery<any>(sql, params);
}

export async function adminAdjustCredits(input: {
  userId: string;
  serviceId: string;
  amount: number;
  reason: string;
  actor: SessionUser;
}): Promise<{ balanceAfter: number }> {
  if (!Number.isFinite(input.amount) || input.amount === 0) throw new BillingError(400, "INVALID_AMOUNT", "Adjustment amount must be a non-zero number.");
  if (!input.reason || input.reason.trim().length < 5) throw new BillingError(400, "REASON_REQUIRED", "A clear adjustment reason is required.");
  const service = await dbOne<{ id: string }>("SELECT id FROM services WHERE id = ?", [input.serviceId]);
  if (!service) throw new BillingError(404, "SERVICE_NOT_FOUND", "Service not found.");
  return withTransaction(async (conn) => {
    const ex = asEx(conn);
    const bal = await dbOne<any>("SELECT * FROM service_balances WHERE user_id = ? AND service_id = ? FOR UPDATE", [input.userId, input.serviceId], ex);
    if (!bal) {
      if (input.amount < 0) throw new BillingError(409, "NO_BALANCE", "Cannot deduct from an empty balance.");
      const expires = new Date(Date.now() + 30 * 86400_000);
      await dbExec(
        "INSERT INTO service_balances (user_id, service_id, credits_remaining, credits_used, expires_at) VALUES (?, ?, ?, 0, ?)",
        [input.userId, input.serviceId, input.amount, expires],
        ex,
      );
    } else {
      const next = Number(bal.credits_remaining) + input.amount;
      if (next < 0) throw new BillingError(409, "INSUFFICIENT_CREDITS", "Adjustment would make the balance negative.");
      await dbExec("UPDATE service_balances SET credits_remaining = ? WHERE user_id = ? AND service_id = ?", [next, input.userId, input.serviceId], ex);
    }
    const after = await dbOne<{ credits_remaining: number }>("SELECT credits_remaining FROM service_balances WHERE user_id = ? AND service_id = ?", [input.userId, input.serviceId], ex);
    const balanceAfter = Number(after?.credits_remaining ?? 0);
    await dbExec(
      `INSERT INTO credit_transactions (id, user_id, service_id, type, amount, balance_after, description, reference_type, reference_id, created_by)
       VALUES (?, ?, ?, 'adjustment', ?, ?, ?, 'admin_adjustment', ?, ?)`,
      [newId(), input.userId, input.serviceId, input.amount, balanceAfter, input.reason.trim().slice(0, 255), input.actor.id, input.actor.id],
      ex,
    );
    await writeAudit({ actor: input.actor, action: "credits.adjusted", entityType: "service_balance", entityId: `${input.userId}:${input.serviceId}`, metadata: { amount: input.amount, reason: input.reason.slice(0, 200) } }, ex);
    return { balanceAfter };
  });
}
