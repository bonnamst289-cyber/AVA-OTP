import { dbExec, dbOne, dbQuery, isDuplicateKeyError, parseJsonColumn, withTransaction, type DbExecutor } from "./db";
import { newId } from "./crypto";
import { ConfigurationError, env, isDevOrTest, isProductionLike } from "./env";
import { getCatalog, getDurationForCheckout } from "./catalog";
import { getActiveSubscription } from "./billing";
import { emitWebhookEvent } from "./webhooks";
import { createNotification } from "./notifications";
import { writeAudit } from "./audit";
import type { SessionUser } from "./auth";
import {
  createPaymentCheckout,
  PaymentProviderError,
  verifyPaymentInvoice,
  type NormalizedPaymentStatus,
  type PaymentProviderName,
  type PaymentVerificationResult,
} from "./adapters/payment";
import { resolvePaymentProvider } from "./providers";

export class PaymentError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PaymentError";
    this.status = status;
    this.code = code;
  }
}

function asEx(conn: unknown): DbExecutor {
  return conn as DbExecutor;
}

function appBase(): string {
  return env("APP_URL", "http://localhost:3000").replace(/\/+$/, "");
}

function returnUrls(provider: PaymentProviderName): { returnUrl: string; cancelUrl: string; webhookUrl?: string } {
  if (provider === "mock") {
    return {
      returnUrl: `${appBase()}/api/v1/payments/mock/callback`,
      cancelUrl: env("PAYMENT_CANCEL_URL", `${appBase()}/dashboard/billing?payment=cancelled`),
    };
  }
  return {
    returnUrl: env("PAYMENT_RETURN_URL", `${appBase()}/api/v1/payments/uddoktapay/callback`),
    cancelUrl: env("PAYMENT_CANCEL_URL", `${appBase()}/dashboard/billing?payment=cancelled`),
    webhookUrl: env("PAYMENT_WEBHOOK_URL", `${appBase()}/api/v1/payments/uddoktapay/webhook`),
  };
}

export interface CheckoutResult {
  transactionId: string;
  status: string;
  provider: string;
  checkoutUrl: string;
  amount: number;
  currency: string;
  packageDurationId: string;
  paymentMode: string;
  reused: boolean;
}

export async function createCheckout(
  user: SessionUser,
  input: { packageDurationId: string; idempotencyKey?: string | null },
): Promise<CheckoutResult> {
  if (!user.email) {
    throw new PaymentError(409, "EMAIL_REQUIRED", "Add an email address in Account settings before purchasing a package. UddoktaPay requires a customer email.");
  }
  const duration = await getDurationForCheckout(input.packageDurationId);
  if (!duration) throw new PaymentError(404, "PACKAGE_NOT_FOUND", "The selected package option was not found.");
  const price = duration.price === null ? null : Number(duration.price);
  const credits = duration.credits === null ? null : Number(duration.credits);

  if (price === null || price <= 0 || credits === null || credits <= 0) {
    throw new PaymentError(409, "PACKAGE_CONFIGURATION_REQUIRED", "This package is not configured yet. A price and credit quantity must be set by the Super Admin before purchase.");
  }
  if (duration.service_status !== "active") throw new PaymentError(409, "SERVICE_UNAVAILABLE", "This service is currently disabled.");
  if (!duration.package_active) throw new PaymentError(409, "PACKAGE_UNAVAILABLE", "This package is not currently available.");
  if (!duration.package_purchase_enabled || !duration.purchase_enabled || !duration.is_active) {
    throw new PaymentError(409, "PURCHASE_DISABLED", "This package option is not currently open for purchase.");
  }

  const idempotencyKey = (input.idempotencyKey || newId()).slice(0, 128).trim();
  const existing = await dbOne<any>("SELECT * FROM payment_transactions WHERE user_id = ? AND idempotency_key = ? LIMIT 1", [user.id, idempotencyKey]);
  if (existing) {
    if (existing.package_duration_id !== input.packageDurationId) {
      throw new PaymentError(409, "IDEMPOTENCY_CONFLICT", "This idempotency key was already used with a different package option.");
    }
    return checkoutResultFromRow(existing, true);
  }

  let provider: PaymentProviderName;
  try {
    provider = await resolvePaymentProvider();
  } catch (error) {
    if (error instanceof ConfigurationError) throw new PaymentError(503, "PAYMENT_NOT_CONFIGURED", error.message);
    throw error;
  }

  const active = await getActiveSubscription(user.id, duration.pkg_service_id);
  const paymentMode = !active ? "new" : active.package_id === duration.package_id ? "renew" : "switch";
  const transactionId = newId();
  const months = Number(duration.duration_months);
  const metadata: Record<string, unknown> = {
    transactionId,
    credits,
    months,
    tier: duration.tier,
    serviceId: duration.pkg_service_id,
    packageName: duration.package_name,
    currency: duration.currency,
  };

  try {
    await dbExec(
      `INSERT INTO payment_transactions
       (id, user_id, service_id, package_id, package_duration_id, provider, provider_invoice_id, status, amount, currency, checkout_url, payment_mode, idempotency_key, metadata)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 'pending', ?, ?, NULL, ?, ?, CAST(? AS JSON))`,
      [transactionId, user.id, duration.pkg_service_id, duration.package_id, duration.package_duration_id, provider, price, duration.currency, paymentMode, idempotencyKey, JSON.stringify(metadata)],
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const raced = await dbOne<any>("SELECT * FROM payment_transactions WHERE user_id = ? AND idempotency_key = ? LIMIT 1", [user.id, idempotencyKey]);
      if (raced) return checkoutResultFromRow(raced, true);
    }
    throw error;
  }

  const urls = returnUrls(provider);
  try {
    const checkout = await createPaymentCheckout({
      transactionId,
      amount: price,
      currency: duration.currency,
      fullName: user.name || "AVA OTP Developer",
      email: user.email,
      returnUrl: urls.returnUrl,
      cancelUrl: urls.cancelUrl,
      webhookUrl: urls.webhookUrl,
      metadata: {
        transaction_id: transactionId,
        user_id: user.id,
        service_id: duration.pkg_service_id,
        package_duration_id: duration.package_duration_id,
      },
    });
    await dbExec(
      "UPDATE payment_transactions SET provider_invoice_id = ?, checkout_url = ?, metadata = CAST(? AS JSON) WHERE id = ? AND user_id = ?",
      [checkout.providerInvoiceId, checkout.checkoutUrl, JSON.stringify({ ...metadata, provider: checkout.provider }), transactionId, user.id],
    );
    const row = await dbOne<any>("SELECT * FROM payment_transactions WHERE id = ?", [transactionId]);
    await writeAudit({ actor: user, action: "payment.checkout_created", entityType: "payment_transaction", entityId: transactionId, metadata: { provider, amount: price, currency: duration.currency, paymentMode } });
    return checkoutResultFromRow(row, false);
  } catch (error) {
    const message = error instanceof PaymentProviderError ? error.message : error instanceof Error ? error.message : "Payment initialization failed";
    await dbExec("UPDATE payment_transactions SET status = 'failed', failure_reason = ? WHERE id = ? AND status = 'pending'", [message.slice(0, 500), transactionId]).catch(() => undefined);
    if (error instanceof PaymentProviderError) throw new PaymentError(502, error.code, error.message);
    if (error instanceof ConfigurationError) throw new PaymentError(503, "PAYMENT_NOT_CONFIGURED", error.message);
    throw new PaymentError(502, "PAYMENT_INIT_FAILED", "The payment gateway could not initialize checkout.");
  }
}

function checkoutResultFromRow(row: any, reused: boolean): CheckoutResult {
  return {
    transactionId: row.id,
    status: row.status,
    provider: row.provider,
    checkoutUrl: row.checkout_url ?? "",
    amount: Number(row.amount),
    currency: row.currency,
    packageDurationId: row.package_duration_id,
    paymentMode: row.payment_mode,
    reused,
  };
}

export interface VerificationOutcome {
  status: NormalizedPaymentStatus | "already_completed";
  activated: boolean;
  transactionId: string | null;
  subscriptionId: string | null;
  invoiceNumber: string | null;
  message: string;
}

function statusMessage(status: string): string {
  switch (status) {
    case "completed":
    case "already_completed":
      return "Payment verified. Your package is active.";
    case "pending":
      return "Payment is still pending with the gateway. Your package will activate only after verification of a successful payment.";
    case "cancelled":
      return "Payment was cancelled. No package was activated.";
    default:
      return "Payment was not successful. No package was activated.";
  }
}

function safeVerificationPayload(verification: PaymentVerificationResult): Record<string, unknown> {
  return {
    provider: verification.provider,
    rawStatus: verification.rawStatus,
    paymentMethod: verification.paymentMethod,
    transactionId: verification.providerTransactionId,
    verifiedAt: new Date().toISOString(),
  };
}

/**
 * Authoritative payment verification and idempotent activation.
 * Frontend redirects are never trusted; this function calls the gateway's Verify API,
 * matches the transaction and amount, and activates the package inside one DB transaction.
 */
export async function processPaymentVerification(input: {
  provider: PaymentProviderName;
  invoiceId: string;
  source: "callback" | "webhook" | "mock";
}): Promise<VerificationOutcome> {
  const verification = await verifyPaymentInvoice(input.provider, input.invoiceId);
  const metaTxId = typeof verification.metadata.transaction_id === "string" ? verification.metadata.transaction_id : null;
  let txId = metaTxId;

  if (!txId) {
    const byInvoice = await dbOne<{ id: string; provider: string; status: string; subscription_id: string | null }>(
      "SELECT id, provider, status, subscription_id FROM payment_transactions WHERE provider = ? AND provider_invoice_id = ? LIMIT 1",
      [input.provider, verification.providerInvoiceId],
    );
    if (byInvoice) txId = byInvoice.id;
  }

  if (verification.status !== "completed") {
    if (txId) {
      const tx = await dbOne<any>("SELECT * FROM payment_transactions WHERE id = ? LIMIT 1", [txId]);
      if (tx && tx.provider === input.provider && tx.status === "pending" && (verification.status === "failed" || verification.status === "cancelled")) {
        await dbExec(
          "UPDATE payment_transactions SET status = ?, failure_reason = ?, verified_at = NOW(3) WHERE id = ? AND status = 'pending'",
          [verification.status, `Gateway reported ${verification.rawStatus || verification.status}`.slice(0, 500), txId],
        );
      }
    }
    return {
      status: verification.status,
      activated: false,
      transactionId: txId,
      subscriptionId: null,
      invoiceNumber: null,
      message: statusMessage(verification.status),
    };
  }

  if (!txId) {
    throw new PaymentError(400, "PAYMENT_METADATA_MISMATCH", "Verified payment does not reference a known transaction.");
  }
  if (metaTxId) {
    const meta = await dbOne<any>("SELECT id, provider FROM payment_transactions WHERE id = ? LIMIT 1", [metaTxId]);
    if (!meta || meta.provider !== input.provider) {
      throw new PaymentError(400, "PAYMENT_METADATA_MISMATCH", "Verified payment metadata does not match a pending transaction.");
    }
  }

  return withTransaction(async (conn) => {
    const ex = asEx(conn);
    const tx = await dbOne<any>("SELECT * FROM payment_transactions WHERE id = ? LIMIT 1 FOR UPDATE", [txId], ex);
    if (!tx) throw new PaymentError(404, "PAYMENT_NOT_FOUND", "Payment transaction was not found.");
    if (tx.provider !== input.provider) throw new PaymentError(400, "PAYMENT_PROVIDER_MISMATCH", "Payment provider does not match the transaction order.");

    const expected = Number(tx.amount);
    if (verification.amount === null || Math.abs(Number(verification.amount) - expected) > 0.005) {
      await dbExec(
        "UPDATE payment_transactions SET failure_reason = ? WHERE id = ? AND status = 'pending'",
        [`Verified amount mismatch (expected ${expected.toFixed(2)} ${tx.currency})`.slice(0, 500), tx.id],
        ex,
      );
      await writeAudit({ actor: null, action: "payment.verification_rejected", entityType: "payment_transaction", entityId: tx.id, metadata: { reason: "amount_mismatch", source: input.source } }, ex);
      throw new PaymentError(400, "PAYMENT_AMOUNT_MISMATCH", "Verified payment amount does not match the order amount. The package was not activated.");
    }

    if (tx.status === "completed") {
      if (tx.provider_invoice_id && tx.provider_invoice_id !== verification.providerInvoiceId) {
        throw new PaymentError(409, "PAYMENT_INVOICE_MISMATCH", "Payment invoice does not match the completed transaction.");
      }
      const invoice = await dbOne<any>("SELECT invoice_number FROM invoices WHERE payment_transaction_id = ? LIMIT 1", [tx.id], ex);
      return {
        status: "already_completed" as const,
        activated: false,
        transactionId: tx.id,
        subscriptionId: tx.subscription_id,
        invoiceNumber: invoice?.invoice_number ?? null,
        message: statusMessage("already_completed"),
      };
    }
    if (tx.status !== "pending") {
      throw new PaymentError(409, "PAYMENT_NOT_PENDING", `Payment transaction is ${tx.status} and cannot be activated.`);
    }
    if (tx.provider_invoice_id && tx.provider_invoice_id !== verification.providerInvoiceId) {
      throw new PaymentError(409, "PAYMENT_INVOICE_MISMATCH", "Payment invoice does not match the transaction order.");
    }

    const activated = await activatePurchase(tx, verification, ex, input.source);

    await writeAudit(
      {
        actor: { id: tx.user_id, roleId: "system" },
        action: "payment.completed",
        entityType: "payment_transaction",
        entityId: tx.id,
        metadata: {
          source: input.source,
          provider: input.provider,
          amount: expected,
          currency: tx.currency,
          serviceId: tx.service_id,
          subscriptionId: activated.subscriptionId,
          invoiceNumber: activated.invoiceNumber,
          packageDurationId: tx.package_duration_id,
        },
      },
      ex,
    );

    return {
      status: "completed" as const,
      activated: true,
      transactionId: tx.id,
      subscriptionId: activated.subscriptionId,
      invoiceNumber: activated.invoiceNumber,
      message: statusMessage("completed"),
    };
  });
}

async function activatePurchase(
  tx: any,
  verification: PaymentVerificationResult,
  ex: DbExecutor,
  source: string,
): Promise<{ subscriptionId: string; invoiceNumber: string }> {
  const duration = await getDurationForCheckout(tx.package_duration_id, ex);
  if (!duration) throw new PaymentError(409, "PACKAGE_NOT_FOUND", "The purchased package option no longer exists.");
  if (duration.service_status !== "active") throw new PaymentError(409, "SERVICE_UNAVAILABLE", "This service was disabled before the payment could be activated.");
  if (!duration.package_active) throw new PaymentError(409, "PACKAGE_UNAVAILABLE", "This package was disabled before the payment could be activated.");

  const meta = parseJsonColumn<Record<string, unknown>>(tx.metadata, {});
  const credits = Number(meta.credits ?? duration.credits);
  const months = Number(meta.months ?? duration.duration_months);
  if (!Number.isFinite(credits) || credits <= 0 || !Number.isFinite(months) || months <= 0) {
    throw new PaymentError(409, "PACKAGE_CONFIGURATION_REQUIRED", "The purchased package snapshot is invalid.");
  }

  const now = new Date();
  const activeSubs = await dbQuery<any>(
    "SELECT * FROM subscriptions WHERE user_id = ? AND service_id = ? AND status = 'active' FOR UPDATE",
    [tx.user_id, tx.service_id],
    ex,
  );
  let baseMs = now.getTime();
  for (const sub of activeSubs) {
    const exp = new Date(sub.expires_at).getTime();
    if (exp > baseMs) baseMs = exp;
  }
  const base = new Date(baseMs);
  const expiresRow = await dbOne<{ expires_at: Date }>("SELECT DATE_ADD(?, INTERVAL ? MONTH) AS expires_at", [base, months], ex);
  const expiresAt = expiresRow?.expires_at ?? new Date(baseMs + months * 30 * 86400_000);
  const subscriptionId = newId();

  await dbExec(
    `UPDATE subscriptions SET status = 'superseded', superseded_by = ?, cancelled_at = NOW(3),
       cancel_reason = CASE WHEN ? = 'renew' THEN 'Replaced by manual renewal' ELSE 'Replaced by package change' END
     WHERE user_id = ? AND service_id = ? AND status = 'active'`,
    [subscriptionId, tx.payment_mode, tx.user_id, tx.service_id],
    ex,
  );

  await dbExec(
    `INSERT INTO subscriptions (id, user_id, service_id, project_id, package_id, package_duration_id, status, amount_paid, currency, credits_granted, starts_at, expires_at, auto_renew)
     VALUES (?, ?, ?, NULL, ?, ?, 'active', ?, ?, ?, ?, ?, 0)`,
    [subscriptionId, tx.user_id, tx.service_id, tx.package_id, tx.package_duration_id, tx.amount, tx.currency, credits, now, expiresAt],
    ex,
  );

  const bal = await dbOne<any>("SELECT * FROM service_balances WHERE user_id = ? AND service_id = ? FOR UPDATE", [tx.user_id, tx.service_id], ex);
  let balanceAfter: number;
  if (bal) {
    balanceAfter = Number(bal.credits_remaining) + credits;
    await dbExec(
      "UPDATE service_balances SET credits_remaining = ?, expires_at = ? WHERE user_id = ? AND service_id = ?",
      [balanceAfter, expiresAt, tx.user_id, tx.service_id],
      ex,
    );
  } else {
    balanceAfter = credits;
    await dbExec(
      "INSERT INTO service_balances (user_id, service_id, credits_remaining, credits_reserved, credits_used, expires_at) VALUES (?, ?, ?, 0, 0, ?)",
      [tx.user_id, tx.service_id, credits, expiresAt],
      ex,
    );
  }

  await dbExec(
    `INSERT INTO credit_transactions (id, user_id, service_id, subscription_id, type, amount, balance_after, description, reference_type, reference_id, idempotency_key)
     VALUES (?, ?, ?, ?, 'grant', ?, ?, ?, 'payment', ?, ?)`,
    [
      newId(), tx.user_id, tx.service_id, subscriptionId, credits, balanceAfter,
      `Package purchase: ${duration.package_name} (${months} month${months === 1 ? "" : "s"})`,
      tx.id, `payment:${tx.id}:grant`,
    ],
    ex,
  );

  await dbExec(
    `UPDATE payment_transactions
     SET status = 'completed', subscription_id = ?, provider_invoice_id = ?, provider_transaction_id = ?, fee = ?, charged_amount = ?,
         payment_method = ?, sender_number = ?, provider_payload = CAST(? AS JSON), paid_at = COALESCE(paid_at, NOW(3)), verified_at = NOW(3), failure_reason = NULL
     WHERE id = ? AND status = 'pending'`,
    [
      subscriptionId, verification.providerInvoiceId, verification.providerTransactionId, verification.fee, verification.chargedAmount,
      verification.paymentMethod, verification.senderNumber, JSON.stringify({ ...safeVerificationPayload(verification), source }), tx.id,
    ],
    ex,
  );

  const invoiceNumber = `INV-${now.toISOString().slice(0, 7).replace("-", "")}-${tx.id.slice(0, 8).toUpperCase()}`;
  const lineItems = [
    {
      description: `${duration.service_name} — ${duration.package_name} (${months} month${months === 1 ? "" : "s"})`,
      quantity: 1,
      unitAmount: Number(tx.amount),
      amount: Number(tx.amount),
      credits,
    },
  ];
  await dbExec(
    `INSERT IGNORE INTO invoices (id, user_id, payment_transaction_id, invoice_number, status, subtotal, total, currency, line_items, issued_at, paid_at)
     VALUES (?, ?, ?, ?, 'paid', ?, ?, ?, CAST(? AS JSON), NOW(3), NOW(3))`,
    [newId(), tx.user_id, tx.id, invoiceNumber, tx.amount, tx.amount, tx.currency, JSON.stringify(lineItems)],
    ex,
  );

  const packageLabel = `${duration.service_name} ${duration.package_name}`;
  await createNotification(
    {
      userId: tx.user_id,
      type: "payment",
      title: "Payment successful — package activated",
      body: `${packageLabel} is active with ${credits.toLocaleString("en-US")} credits. Invoice ${invoiceNumber}. Valid until ${expiresAt.toISOString().slice(0, 10)}.`,
      link: "/dashboard/billing",
    },
    ex,
  );

  const eventData = {
    transactionId: tx.id,
    invoiceNumber,
    amount: Number(tx.amount),
    currency: tx.currency,
    serviceId: tx.service_id,
    subscriptionId,
    packageDurationId: tx.package_duration_id,
    packageName: packageLabel,
    creditsGranted: credits,
    expiresAt: expiresAt.toISOString(),
  };
  await emitWebhookEvent({ userId: tx.user_id, projectId: null, eventType: "payment.success", data: eventData, executor: ex });
  await emitWebhookEvent({ userId: tx.user_id, projectId: null, eventType: "subscription.activated", data: eventData, executor: ex });

  return { subscriptionId, invoiceNumber };
}

/**
 * Development mock gateway action. Marks the mock invoice as approved/cancelled/failed.
 * Requires the authenticated owner; real gateways never use this path.
 */
export async function setMockGatewayOutcome(user: SessionUser, invoiceId: string, outcome: "approved" | "cancelled" | "failed"): Promise<string> {
  if (isProductionLike()) throw new PaymentError(403, "MOCK_DISABLED", "The mock gateway is disabled in production.");
  if (!isDevOrTest()) throw new PaymentError(403, "MOCK_DISABLED", "The mock gateway is only available in development and tests.");
  const status = outcome === "approved" ? "completed" : outcome === "cancelled" ? "cancelled" : "failed";
  const tx = await dbOne<any>("SELECT * FROM payment_transactions WHERE provider_invoice_id = ? AND provider = 'mock' LIMIT 1", [invoiceId]);
  if (!tx) throw new PaymentError(404, "PAYMENT_NOT_FOUND", "Mock invoice not found.");
  if (tx.user_id !== user.id) throw new PaymentError(403, "FORBIDDEN", "This mock invoice belongs to another account.");
  if (tx.status !== "pending") throw new PaymentError(409, "PAYMENT_NOT_PENDING", `This payment is already ${tx.status}.`);
  await dbExec(
    "UPDATE payment_transactions SET provider_payload = JSON_SET(COALESCE(provider_payload, JSON_OBJECT()), '$.mockStatus', ?) WHERE id = ? AND status = 'pending'",
    [status, tx.id],
  );
  return tx.id;
}

/* ───────────────────────── Queries ───────────────────────── */

export async function getPaymentTransactionForUser(userId: string, transactionId: string) {
  const row = await dbOne<any>(
    `SELECT t.*, s.name_en AS service_name, p.name_en AS package_name, d.duration_months, i.invoice_number, i.id AS invoice_id
     FROM payment_transactions t
     JOIN services s ON s.id = t.service_id
     JOIN packages p ON p.id = t.package_id
     JOIN package_durations d ON d.id = t.package_duration_id
     LEFT JOIN invoices i ON i.payment_transaction_id = t.id
     WHERE t.id = ? AND t.user_id = ? LIMIT 1`,
    [transactionId, userId],
  );
  return row;
}

export async function listPaymentsForUser(userId: string, limit = 50) {
  return dbQuery<any>(
    `SELECT t.id, t.service_id, s.name_en AS service_name, t.package_id, p.name_en AS package_name, t.package_duration_id, d.duration_months,
            t.provider, t.status, t.amount, t.currency, t.payment_mode, t.payment_method, t.checkout_url, t.failure_reason,
            t.paid_at, t.verified_at, t.created_at, i.invoice_number, i.id AS invoice_id, t.subscription_id
     FROM payment_transactions t
     JOIN services s ON s.id = t.service_id
     JOIN packages p ON p.id = t.package_id
     JOIN package_durations d ON d.id = t.package_duration_id
     LEFT JOIN invoices i ON i.payment_transaction_id = t.id
     WHERE t.user_id = ? ORDER BY t.created_at DESC LIMIT ${Math.min(100, Math.max(1, limit))}`,
    [userId],
  );
}

export async function listInvoicesForUser(userId: string) {
  const rows = await dbQuery<any>(
    `SELECT i.*, t.service_id, t.status AS payment_status, t.payment_method
     FROM invoices i JOIN payment_transactions t ON t.id = i.payment_transaction_id
     WHERE i.user_id = ? ORDER BY i.created_at DESC LIMIT 100`,
    [userId],
  );
  return rows.map((r) => ({ ...r, line_items: parseJsonColumn(r.line_items, []) }));
}

export async function getInvoiceForUser(userId: string, invoiceId: string) {
  const row = await dbOne<any>(
    `SELECT i.*, t.service_id, t.status AS payment_status, t.payment_method, u.name AS customer_name, u.phone AS customer_phone, u.email AS customer_email
     FROM invoices i JOIN payment_transactions t ON t.id = i.payment_transaction_id JOIN users u ON u.id = i.user_id
     WHERE i.id = ? AND i.user_id = ? LIMIT 1`,
    [invoiceId, userId],
  );
  return row ? { ...row, line_items: parseJsonColumn(row.line_items, []) } : null;
}

export async function adminListPayments(filters: { status?: string; userId?: string; limit?: number; offset?: number } = {}) {
  const where: string[] = ["1=1"];
  const params: unknown[] = [];
  if (filters.status) {
    where.push("t.status = ?");
    params.push(filters.status);
  }
  if (filters.userId) {
    where.push("t.user_id = ?");
    params.push(filters.userId);
  }
  const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
  const offset = Math.max(0, filters.offset ?? 0);
  const rows = await dbQuery<any>(
    `SELECT t.id, t.user_id, u.name AS user_name, u.phone AS user_phone, t.service_id, s.name_en AS service_name, t.provider,
            t.provider_invoice_id, t.provider_transaction_id, t.status, t.amount, t.currency, t.payment_mode, t.payment_method,
            t.fee, t.charged_amount, t.failure_reason, t.paid_at, t.verified_at, t.created_at, i.invoice_number
     FROM payment_transactions t JOIN users u ON u.id = t.user_id JOIN services s ON s.id = t.service_id
     LEFT JOIN invoices i ON i.payment_transaction_id = t.id
     WHERE ${where.join(" AND ")} ORDER BY t.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const totalRow = await dbOne<{ total: number }>(`SELECT COUNT(*) AS total FROM payment_transactions t WHERE ${where.join(" AND ")}`, params);
  return { rows, total: Number(totalRow?.total ?? 0), limit, offset };
}
