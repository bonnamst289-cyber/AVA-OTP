import { dbExec, dbHealth, dbOne, dbQuery, parseJsonColumn } from "./db";
import { newId } from "./crypto";
import { assertPermission, AuthError, type SessionUser } from "./auth";
import { ROLE_DEFINITIONS, staticPermissionsForRole, isStaffRole, ROLE_IDS } from "./permissions";
import { writeAudit } from "./audit";
import { createNotification } from "./notifications";

export class AdminError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "AdminError";
    this.status = status;
    this.code = code;
  }
}

const REFUND_STATUSES = ["pending", "processed", "failed"] as const;
const EXPENSE_CATEGORIES = ["provider_cost", "infrastructure", "marketing", "salaries", "software", "support", "tax", "other"] as const;

function dateRangeWhere(column: string, from?: string, to?: string, params: unknown[] = []): string[] {
  const where: string[] = [];
  if (from) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new AdminError(400, "INVALID_DATE", "Dates must use YYYY-MM-DD format.");
    where.push(`${column} >= ?`);
    params.push(`${from} 00:00:00`);
  }
  if (to) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new AdminError(400, "INVALID_DATE", "Dates must use YYYY-MM-DD format.");
    where.push(`${column} <= ?`);
    params.push(`${to} 23:59:59`);
  }
  return where;
}

/* ───────────────────────── Dashboard ───────────────────────── */

export async function adminOverview() {
  const [
    developers,
    staff,
    activeSubscriptions,
    completedRevenue,
    monthRevenue,
    pendingPayments,
    openTickets,
    escalatedTickets,
    recentPayments,
    recentTickets,
    recentDevelopers,
    revenueByService,
    balances,
  ] = await Promise.all([
    dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM users WHERE role_id = 'developer' AND deleted_at IS NULL"),
    dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM users WHERE role_id <> 'developer' AND deleted_at IS NULL"),
    dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM subscriptions WHERE status = 'active' AND expires_at > NOW(3)"),
    dbOne<{ total: number | null }>("SELECT SUM(amount) AS total FROM payment_transactions WHERE status = 'completed'"),
    dbOne<{ total: number | null }>(
      "SELECT SUM(amount) AS total FROM payment_transactions WHERE status = 'completed' AND paid_at >= DATE_FORMAT(NOW(3), '%Y-%m-01 00:00:00')",
    ),
    dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM payment_transactions WHERE status = 'pending'"),
    dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM support_tickets WHERE status IN ('open','in_progress','escalated','waiting_customer')"),
    dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM support_tickets WHERE status = 'escalated'"),
    dbQuery<any>(
      `SELECT t.id, t.user_id, u.name AS user_name, t.service_id, s.name_en AS service_name, t.provider, t.status, t.amount, t.currency, t.created_at
       FROM payment_transactions t JOIN users u ON u.id = t.user_id JOIN services s ON s.id = t.service_id
       ORDER BY t.created_at DESC LIMIT 8`,
    ),
    dbQuery<any>(
      `SELECT t.id, t.ticket_number, t.subject, t.priority, t.status, t.created_at, u.name AS requester_name
       FROM support_tickets t JOIN users u ON u.id = t.user_id ORDER BY t.created_at DESC LIMIT 8`,
    ),
    dbQuery<any>(
      `SELECT u.id, u.name, u.phone, u.email, u.status, u.created_at FROM users u
       WHERE u.role_id = 'developer' AND u.deleted_at IS NULL ORDER BY u.created_at DESC LIMIT 8`,
    ),
    dbQuery<any>(
      `SELECT t.service_id, s.name_en AS service_name, SUM(t.amount) AS revenue, COUNT(*) AS payments
       FROM payment_transactions t JOIN services s ON s.id = t.service_id
       WHERE t.status = 'completed' GROUP BY t.service_id, s.name_en ORDER BY revenue DESC`,
    ),
    dbQuery<any>(
      `SELECT service_id, SUM(credits_remaining) AS credits_remaining, SUM(credits_reserved) AS credits_reserved, SUM(credits_used) AS credits_used
       FROM service_balances GROUP BY service_id`,
    ),
  ]);

  return {
    totals: {
      developers: Number(developers?.total ?? 0),
      staff: Number(staff?.total ?? 0),
      activeSubscriptions: Number(activeSubscriptions?.total ?? 0),
      revenueTotal: Number(completedRevenue?.total ?? 0),
      revenueThisMonth: Number(monthRevenue?.total ?? 0),
      pendingPayments: Number(pendingPayments?.total ?? 0),
      openTickets: Number(openTickets?.total ?? 0),
      escalatedTickets: Number(escalatedTickets?.total ?? 0),
      currency: "BDT",
    },
    revenueByService: revenueByService.map((r) => ({ ...r, revenue: Number(r.revenue ?? 0), payments: Number(r.payments ?? 0) })),
    balances: balances.map((b) => ({
      serviceId: b.service_id,
      creditsRemaining: Number(b.credits_remaining ?? 0),
      creditsReserved: Number(b.credits_reserved ?? 0),
      creditsUsed: Number(b.credits_used ?? 0),
    })),
    recentPayments,
    recentTickets,
    recentDevelopers,
  };
}

/* ───────────────────────── Developers & staff ───────────────────────── */

export async function listDevelopers(filters: { search?: string; status?: string; limit?: number; offset?: number } = {}) {
  const where: string[] = ["u.role_id = 'developer'", "u.deleted_at IS NULL"];
  const params: unknown[] = [];
  if (filters.search) {
    const like = `%${String(filters.search).trim().slice(0, 100)}%`;
    where.push("(u.name LIKE ? OR u.phone LIKE ? OR u.email LIKE ?)");
    params.push(like, like, like);
  }
  if (filters.status === "active" || filters.status === "suspended") {
    where.push("u.status = ?");
    params.push(filters.status);
  }
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(filters.limit) || 25)));
  const offset = Math.max(0, Math.trunc(Number(filters.offset) || 0));
  const base = `FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id WHERE ${where.join(" AND ")}`;
  const rows = await dbQuery<any>(
    `SELECT u.id, u.name, u.phone, u.email, u.status, u.created_at, u.last_login_at, p.company_name, p.country,
            (SELECT COUNT(*) FROM projects pr WHERE pr.user_id = u.id AND pr.deleted_at IS NULL) AS project_count,
            (SELECT COUNT(*) FROM subscriptions s WHERE s.user_id = u.id AND s.status = 'active' AND s.expires_at > NOW(3)) AS active_subscriptions,
            (SELECT COALESCE(SUM(t.amount), 0) FROM payment_transactions t WHERE t.user_id = u.id AND t.status = 'completed') AS total_spent,
            (SELECT COUNT(*) FROM support_tickets st WHERE st.user_id = u.id AND st.status IN ('open','in_progress','escalated','waiting_customer')) AS open_tickets
     ${base} ORDER BY u.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const count = await dbOne<{ total: number }>(`SELECT COUNT(*) AS total ${base}`, params);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      email: r.email,
      status: r.status,
      companyName: r.company_name ?? null,
      country: r.country ?? null,
      createdAt: r.created_at,
      lastLoginAt: r.last_login_at,
      projectCount: Number(r.project_count ?? 0),
      activeSubscriptions: Number(r.active_subscriptions ?? 0),
      totalSpent: Number(r.total_spent ?? 0),
      openTickets: Number(r.open_tickets ?? 0),
    })),
    total: Number(count?.total ?? 0),
    limit,
    offset,
  };
}

export async function getDeveloperDetail(userId: string) {
  const user = await dbOne<any>(
    `SELECT u.id, u.name, u.phone, u.email, u.avatar_url, u.role_id, u.status, u.email_verified_at, u.phone_verified_at,
            u.last_login_at, u.created_at, p.company_name, p.country, p.address, p.preferred_language, p.timezone
     FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ? AND u.role_id = 'developer' LIMIT 1`,
    [userId],
  );
  if (!user) throw new AdminError(404, "DEVELOPER_NOT_FOUND", "Developer account not found.");
  const [balances, subscriptions, payments, projects, tickets, usage] = await Promise.all([
    dbQuery<any>(
      `SELECT b.service_id, s.name_en AS service_name, b.credits_remaining, b.credits_reserved, b.credits_used, b.expires_at
       FROM service_balances b JOIN services s ON s.id = b.service_id WHERE b.user_id = ? ORDER BY s.sort_order`,
      [userId],
    ),
    dbQuery<any>(
      `SELECT sub.id, sub.service_id, s.name_en AS service_name, sub.status, sub.amount_paid, sub.currency, sub.credits_granted,
              sub.starts_at, sub.expires_at, sub.created_at, p.tier
       FROM subscriptions sub JOIN services s ON s.id = sub.service_id JOIN packages p ON p.id = sub.package_id
       WHERE sub.user_id = ? ORDER BY sub.created_at DESC LIMIT 25`,
      [userId],
    ),
    dbQuery<any>(
      `SELECT t.id, t.service_id, t.status, t.amount, t.currency, t.provider, t.created_at, t.paid_at, i.invoice_number
       FROM payment_transactions t LEFT JOIN invoices i ON i.payment_transaction_id = t.id
       WHERE t.user_id = ? ORDER BY t.created_at DESC LIMIT 25`,
      [userId],
    ),
    dbQuery<any>(
      "SELECT id, name, description, status, created_at FROM projects WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 50",
      [userId],
    ),
    dbQuery<any>(
      "SELECT id, ticket_number, subject, priority, status, created_at, updated_at FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 25",
      [userId],
    ),
    dbQuery<any>(
      `SELECT id, service_id, quantity, unit, credits_used, revenue_amount, reference_type, reference_id, status, occurred_at
       FROM usage_records WHERE user_id = ? ORDER BY occurred_at DESC LIMIT 25`,
      [userId],
    ),
  ]);
  return {
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      avatarUrl: user.avatar_url,
      roleId: user.role_id,
      status: user.status,
      emailVerifiedAt: user.email_verified_at,
      phoneVerifiedAt: user.phone_verified_at,
      lastLoginAt: user.last_login_at,
      createdAt: user.created_at,
      companyName: user.company_name ?? null,
      country: user.country ?? null,
      address: user.address ?? null,
      preferredLanguage: user.preferred_language ?? "en",
      timezone: user.timezone ?? "Asia/Dhaka",
    },
    balances: balances.map((b) => ({
      ...b,
      credits_remaining: Number(b.credits_remaining),
      credits_reserved: Number(b.credits_reserved),
      credits_used: Number(b.credits_used),
    })),
    subscriptions,
    payments,
    projects,
    tickets,
    usage,
  };
}

export async function setDeveloperStatus(actor: SessionUser, userId: string, status: "active" | "suspended"): Promise<void> {
  assertPermission(actor, "developers.manage");
  if (status !== "active" && status !== "suspended") throw new AdminError(400, "INVALID_STATUS", "Status must be active or suspended.");
  const target = await dbOne<{ id: string; role_id: string; status: string }>("SELECT id, role_id, status FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1", [userId]);
  if (!target || target.role_id !== "developer") throw new AdminError(404, "DEVELOPER_NOT_FOUND", "Developer account not found.");
  await dbExec("UPDATE users SET status = ? WHERE id = ?", [status, userId]);
  if (status === "suspended") {
    await dbExec("UPDATE user_sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [userId]);
  }
  await writeAudit({ actor, action: "developer.status_changed", entityType: "user", entityId: userId, metadata: { from: target.status, to: status } });
}

export async function listStaff() {
  const rows = await dbQuery<any>(
    `SELECT u.id, u.name, u.phone, u.email, u.role_id, r.name AS role_name, u.status, u.last_login_at, u.created_at
     FROM users u JOIN roles r ON r.id = u.role_id WHERE u.role_id <> 'developer' AND u.deleted_at IS NULL
     ORDER BY FIELD(u.role_id, 'super_admin','admin','finance_manager','technical_manager','support_agent'), u.created_at ASC`,
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    email: r.email,
    roleId: r.role_id,
    roleName: r.role_name,
    status: r.status,
    lastLoginAt: r.last_login_at,
    createdAt: r.created_at,
    permissions: staticPermissionsForRole(r.role_id),
  }));
}

export async function setStaffStatus(actor: SessionUser, userId: string, status: "active" | "suspended"): Promise<void> {
  assertPermission(actor, "developers.manage");
  if (status !== "active" && status !== "suspended") throw new AdminError(400, "INVALID_STATUS", "Status must be active or suspended.");
  if (actor.id === userId) throw new AdminError(409, "CANNOT_SUSPEND_SELF", "You cannot change the status of your own account.");
  const target = await dbOne<{ id: string; role_id: string; status: string }>("SELECT id, role_id, status FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1", [userId]);
  if (!target || !isStaffRole(target.role_id)) throw new AdminError(404, "STAFF_NOT_FOUND", "Staff account not found.");
  if (target.role_id === ROLE_IDS.SUPER_ADMIN && actor.roleId !== ROLE_IDS.SUPER_ADMIN) {
    throw new AuthError(403, "FORBIDDEN", "Only a Super Admin can change another Super Admin account.");
  }
  if (target.role_id === ROLE_IDS.SUPER_ADMIN && status === "suspended") {
    const other = await dbOne<{ total: number }>(
      "SELECT COUNT(*) AS total FROM users WHERE role_id = 'super_admin' AND status = 'active' AND id <> ? AND deleted_at IS NULL",
      [userId],
    );
    if (Number(other?.total ?? 0) === 0) throw new AdminError(409, "LAST_SUPER_ADMIN", "At least one active Super Admin account is required.");
  }
  await dbExec("UPDATE users SET status = ? WHERE id = ?", [status, userId]);
  if (status === "suspended") {
    await dbExec("UPDATE user_sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [userId]);
  }
  await writeAudit({ actor, action: "staff.status_changed", entityType: "user", entityId: userId, metadata: { from: target.status, to: status } });
}

export function listRoleDefinitions() {
  return ROLE_DEFINITIONS.map((role) => ({ ...role, permissions: staticPermissionsForRole(role.id) }));
}

/* ───────────────────────── Finance ───────────────────────── */

export async function getFinanceSummary(range: { from?: string; to?: string } = {}) {
  const payParams: unknown[] = [];
  const payWhere = ["t.status = 'completed'", ...dateRangeWhere("t.paid_at", range.from, range.to, payParams)];
  const refundParams: unknown[] = [];
  const refundWhere = ["r.status = 'processed'", ...dateRangeWhere("r.processed_at", range.from, range.to, refundParams)];
  const expenseParams: unknown[] = [];
  const expenseWhere = dateRangeWhere("incurred_at", range.from, range.to, expenseParams);

  const [revenueRow, refundRow, expenseRow, pendingRefunds, paymentCount, byService, byMethod, recentPayments, recentRefunds, recentExpenses, monthlyRevenue, monthlyExpenses] = await Promise.all([
    dbOne<{ total: number | null }>(`SELECT SUM(t.amount) AS total FROM payment_transactions t WHERE ${payWhere.join(" AND ")}`, payParams),
    dbOne<{ total: number | null }>(`SELECT SUM(r.amount) AS total FROM refund_records r WHERE ${refundWhere.join(" AND ")}`, refundParams),
    dbOne<{ total: number | null }>(`SELECT SUM(e.amount) AS total FROM expense_records e ${expenseWhere.length ? `WHERE ${expenseWhere.join(" AND ")}` : ""}`, expenseParams),
    dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM refund_records WHERE status = 'pending'"),
    dbOne<{ total: number }>(`SELECT COUNT(*) AS total FROM payment_transactions t WHERE ${payWhere.join(" AND ")}`, payParams),
    dbQuery<any>(
      `SELECT t.service_id, s.name_en AS service_name, SUM(t.amount) AS revenue, COUNT(*) AS payments
       FROM payment_transactions t JOIN services s ON s.id = t.service_id WHERE ${payWhere.join(" AND ")}
       GROUP BY t.service_id, s.name_en ORDER BY revenue DESC`,
      payParams,
    ),
    dbQuery<any>(
      `SELECT COALESCE(t.payment_method, 'unknown') AS payment_method, COUNT(*) AS payments, SUM(t.amount) AS revenue
       FROM payment_transactions t WHERE ${payWhere.join(" AND ")} GROUP BY COALESCE(t.payment_method, 'unknown') ORDER BY revenue DESC`,
      payParams,
    ),
    dbQuery<any>(
      `SELECT t.id, t.user_id, u.name AS user_name, t.service_id, s.name_en AS service_name, t.provider, t.amount, t.currency, t.payment_method, t.paid_at
       FROM payment_transactions t JOIN users u ON u.id = t.user_id JOIN services s ON s.id = t.service_id
       WHERE t.status = 'completed' ORDER BY t.paid_at DESC LIMIT 10`,
    ),
    dbQuery<any>(
      `SELECT r.id, r.payment_transaction_id, r.user_id, u.name AS user_name, r.amount, r.reason, r.status, r.created_at, r.processed_at
       FROM refund_records r JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC LIMIT 10`,
    ),
    dbQuery<any>("SELECT id, category, provider, amount, currency, description, incurred_at, created_at FROM expense_records ORDER BY incurred_at DESC LIMIT 10"),
    dbQuery<any>(
      `SELECT DATE_FORMAT(t.paid_at, '%Y-%m') AS month, SUM(t.amount) AS total
       FROM payment_transactions t WHERE t.status = 'completed' AND t.paid_at >= DATE_SUB(DATE_FORMAT(NOW(3), '%Y-%m-01 00:00:00'), INTERVAL 11 MONTH)
       GROUP BY DATE_FORMAT(t.paid_at, '%Y-%m') ORDER BY month`,
    ),
    dbQuery<any>(
      `SELECT DATE_FORMAT(incurred_at, '%Y-%m') AS month, SUM(amount) AS total
       FROM expense_records WHERE incurred_at >= DATE_SUB(DATE_FORMAT(NOW(3), '%Y-%m-01 00:00:00'), INTERVAL 11 MONTH)
       GROUP BY DATE_FORMAT(incurred_at, '%Y-%m') ORDER BY month`,
    ),
  ]);

  const revenue = Number(revenueRow?.total ?? 0);
  const refunds = Number(refundRow?.total ?? 0);
  const expenses = Number(expenseRow?.total ?? 0);
  return {
    range: { from: range.from ?? null, to: range.to ?? null },
    revenue,
    refunds,
    expenses,
    netRevenue: Math.round((revenue - refunds) * 100) / 100,
    grossProfit: Math.round((revenue - refunds - expenses) * 100) / 100,
    completedPayments: Number(paymentCount?.total ?? 0),
    pendingRefunds: Number(pendingRefunds?.total ?? 0),
    currency: "BDT",
    revenueByService: byService.map((r) => ({ ...r, revenue: Number(r.revenue ?? 0), payments: Number(r.payments ?? 0) })),
    revenueByMethod: byMethod.map((r) => ({ ...r, revenue: Number(r.revenue ?? 0), payments: Number(r.payments ?? 0) })),
    recentPayments,
    recentRefunds,
    recentExpenses,
    monthlyRevenue: monthlyRevenue.map((r) => ({ month: r.month, total: Number(r.total ?? 0) })),
    monthlyExpenses: monthlyExpenses.map((r) => ({ month: r.month, total: Number(r.total ?? 0) })),
  };
}

export async function listInvoicesAdmin(filters: { status?: string; userId?: string; limit?: number; offset?: number } = {}) {
  const where: string[] = ["1=1"];
  const params: unknown[] = [];
  if (filters.status) {
    where.push("i.status = ?");
    params.push(filters.status);
  }
  if (filters.userId) {
    where.push("i.user_id = ?");
    params.push(filters.userId);
  }
  const limit = Math.min(200, Math.max(1, Math.trunc(Number(filters.limit) || 50)));
  const offset = Math.max(0, Math.trunc(Number(filters.offset) || 0));
  const rows = await dbQuery<any>(
    `SELECT i.*, u.name AS user_name, u.phone AS user_phone, t.payment_method, t.provider
     FROM invoices i JOIN users u ON u.id = i.user_id JOIN payment_transactions t ON t.id = i.payment_transaction_id
     WHERE ${where.join(" AND ")} ORDER BY i.issued_at DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const count = await dbOne<{ total: number }>(`SELECT COUNT(*) AS total FROM invoices i WHERE ${where.join(" AND ")}`, params);
  return {
    rows: rows.map((r) => ({ ...r, line_items: parseJsonColumn(r.line_items, []) })),
    total: Number(count?.total ?? 0),
    limit,
    offset,
  };
}

function serializeRefund(row: any) {
  return {
    id: row.id,
    paymentTransactionId: row.payment_transaction_id,
    userId: row.user_id,
    userName: row.user_name ?? null,
    amount: Number(row.amount),
    reason: row.reason,
    status: row.status,
    providerRefundId: row.provider_refund_id ?? null,
    failureReason: row.failure_reason ?? null,
    createdBy: row.created_by ?? null,
    processedAt: row.processed_at ?? null,
    createdAt: row.created_at,
    paymentAmount: row.payment_amount !== undefined ? Number(row.payment_amount) : undefined,
    invoiceNumber: row.invoice_number ?? undefined,
  };
}

export async function listRefundsAdmin(filters: { status?: string; userId?: string; limit?: number; offset?: number } = {}) {
  const where: string[] = ["1=1"];
  const params: unknown[] = [];
  if (filters.status) {
    if (!REFUND_STATUSES.includes(filters.status as (typeof REFUND_STATUSES)[number])) throw new AdminError(400, "INVALID_STATUS", "Invalid refund status.");
    where.push("r.status = ?");
    params.push(filters.status);
  }
  if (filters.userId) {
    where.push("r.user_id = ?");
    params.push(filters.userId);
  }
  const limit = Math.min(200, Math.max(1, Math.trunc(Number(filters.limit) || 50)));
  const offset = Math.max(0, Math.trunc(Number(filters.offset) || 0));
  const rows = await dbQuery<any>(
    `SELECT r.*, u.name AS user_name, t.amount AS payment_amount, i.invoice_number
     FROM refund_records r JOIN users u ON u.id = r.user_id JOIN payment_transactions t ON t.id = r.payment_transaction_id
     LEFT JOIN invoices i ON i.payment_transaction_id = t.id
     WHERE ${where.join(" AND ")} ORDER BY r.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const count = await dbOne<{ total: number }>(`SELECT COUNT(*) AS total FROM refund_records r WHERE ${where.join(" AND ")}`, params);
  return { rows: rows.map(serializeRefund), total: Number(count?.total ?? 0), limit, offset };
}

/**
 * Records a refund against a completed payment. UddoktaPay does not expose a documented
 * refund API here, so gateway money movement is performed manually and tracked via
 * providerRefundId. No credits are deducted automatically: finance staff can adjust
 * credits separately with an audited adjustment if required.
 */
export async function createRefund(
  actor: SessionUser,
  input: { paymentId: string; amount: number; reason: string; status?: "pending" | "processed"; providerRefundId?: string | null },
): Promise<any> {
  assertPermission(actor, "finance.manage");
  const payment = await dbOne<any>("SELECT * FROM payment_transactions WHERE id = ? LIMIT 1", [input.paymentId]);
  if (!payment) throw new AdminError(404, "PAYMENT_NOT_FOUND", "Payment transaction not found.");
  if (payment.status !== "completed") throw new AdminError(409, "PAYMENT_NOT_REFUNDABLE", "Only completed payments can be refunded.");
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new AdminError(400, "INVALID_AMOUNT", "Refund amount must be greater than zero.");
  const reason = String(input.reason ?? "").trim();
  if (reason.length < 5) throw new AdminError(400, "REASON_REQUIRED", "A refund reason of at least 5 characters is required.");
  const status = input.status === "processed" ? "processed" : "pending";
  const prior = await dbOne<{ total: number | null }>(
    "SELECT SUM(amount) AS total FROM refund_records WHERE payment_transaction_id = ? AND status <> 'failed'",
    [payment.id],
  );
  const already = Number(prior?.total ?? 0);
  const paymentAmount = Number(payment.amount);
  if (already + amount > paymentAmount + 0.0001) {
    throw new AdminError(409, "REFUND_EXCEEDS_PAYMENT", `Refund total cannot exceed the payment amount of ${paymentAmount.toFixed(2)} ${payment.currency}.`);
  }
  const id = newId();
  await dbExec(
    `INSERT INTO refund_records (id, payment_transaction_id, user_id, amount, reason, status, provider_refund_id, created_by, processed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, payment.id, payment.user_id, amount, reason.slice(0, 500), status, input.providerRefundId ? String(input.providerRefundId).trim().slice(0, 191) : null, actor.id, status === "processed" ? new Date() : null],
  );
  await writeAudit({
    actor,
    action: "finance.refund_recorded",
    entityType: "refund_record",
    entityId: id,
    metadata: { paymentId: payment.id, amount, currency: payment.currency, status },
  });
  if (status === "processed") {
    await createNotification({
      userId: payment.user_id,
      type: "refund_processed",
      title: "Refund processed",
      body: `A refund of ${amount.toFixed(2)} ${payment.currency} has been processed for your payment.`,
      link: "/dashboard/billing",
    }).catch(() => undefined);
  }
  const row = await dbOne<any>(
    `SELECT r.*, u.name AS user_name, t.amount AS payment_amount FROM refund_records r
     JOIN users u ON u.id = r.user_id JOIN payment_transactions t ON t.id = r.payment_transaction_id WHERE r.id = ?`,
    [id],
  );
  return serializeRefund(row);
}

export async function updateRefundStatus(
  actor: SessionUser,
  refundId: string,
  status: "pending" | "processed" | "failed",
  options: { providerRefundId?: string | null; failureReason?: string | null } = {},
): Promise<any> {
  assertPermission(actor, "finance.manage");
  if (!REFUND_STATUSES.includes(status)) throw new AdminError(400, "INVALID_STATUS", "Invalid refund status.");
  const existing = await dbOne<any>("SELECT * FROM refund_records WHERE id = ? LIMIT 1", [refundId]);
  if (!existing) throw new AdminError(404, "REFUND_NOT_FOUND", "Refund record not found.");
  if (existing.status === status) return serializeRefund({ ...existing, user_name: null });
  if (existing.status === "processed" && status === "pending") throw new AdminError(409, "INVALID_TRANSITION", "A processed refund cannot be moved back to pending.");
  const fields = ["status = ?"];
  const params: unknown[] = [status];
  if (status === "processed") {
    fields.push("processed_at = COALESCE(processed_at, NOW(3))", "failure_reason = NULL");
  }
  if (status === "failed") {
    fields.push("failure_reason = ?");
    params.push(options.failureReason ? String(options.failureReason).slice(0, 500) : "Refund failed");
  }
  if (options.providerRefundId !== undefined) {
    fields.push("provider_refund_id = ?");
    params.push(options.providerRefundId ? String(options.providerRefundId).trim().slice(0, 191) : null);
  }
  params.push(refundId);
  await dbExec(`UPDATE refund_records SET ${fields.join(", ")} WHERE id = ?`, params);
  await writeAudit({ actor, action: "finance.refund_status_changed", entityType: "refund_record", entityId: refundId, metadata: { from: existing.status, to: status } });
  if (status === "processed") {
    await createNotification({
      userId: existing.user_id,
      type: "refund_processed",
      title: "Refund processed",
      body: `A refund of ${Number(existing.amount).toFixed(2)} has been processed for your payment.`,
      link: "/dashboard/billing",
    }).catch(() => undefined);
  }
  const row = await dbOne<any>(
    `SELECT r.*, u.name AS user_name, t.amount AS payment_amount FROM refund_records r
     JOIN users u ON u.id = r.user_id JOIN payment_transactions t ON t.id = r.payment_transaction_id WHERE r.id = ?`,
    [refundId],
  );
  return serializeRefund(row);
}

export async function recordExpense(
  actor: SessionUser,
  input: { category: string; provider?: string | null; amount: number; currency?: string; description?: string | null; incurredAt?: string | null },
): Promise<any> {
  assertPermission(actor, "finance.manage");
  if (!EXPENSE_CATEGORIES.includes(input.category as (typeof EXPENSE_CATEGORIES)[number])) {
    throw new AdminError(400, "INVALID_CATEGORY", `Expense category must be one of: ${EXPENSE_CATEGORIES.join(", ")}.`);
  }
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new AdminError(400, "INVALID_AMOUNT", "Expense amount must be greater than zero.");
  const currency = String(input.currency ?? "BDT").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new AdminError(400, "INVALID_CURRENCY", "Currency must be a 3-letter code.");
  let incurredAt = new Date();
  if (input.incurredAt) {
    const parsed = new Date(input.incurredAt);
    if (Number.isNaN(parsed.getTime())) throw new AdminError(400, "INVALID_DATE", "Expense date is invalid.");
    incurredAt = parsed;
  }
  const id = newId();
  await dbExec(
    `INSERT INTO expense_records (id, category, provider, amount, currency, description, incurred_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.category,
      input.provider ? String(input.provider).trim().slice(0, 60) : null,
      amount,
      currency,
      input.description ? String(input.description).trim().slice(0, 500) : null,
      incurredAt,
      actor.id,
    ],
  );
  await writeAudit({ actor, action: "finance.expense_recorded", entityType: "expense_record", entityId: id, metadata: { category: input.category, amount, currency } });
  return dbOne<any>("SELECT * FROM expense_records WHERE id = ?", [id]);
}

export async function deleteExpense(actor: SessionUser, expenseId: string): Promise<void> {
  assertPermission(actor, "finance.manage");
  const existing = await dbOne<any>("SELECT * FROM expense_records WHERE id = ? LIMIT 1", [expenseId]);
  if (!existing) throw new AdminError(404, "EXPENSE_NOT_FOUND", "Expense record not found.");
  await dbExec("DELETE FROM expense_records WHERE id = ?", [expenseId]);
  await writeAudit({ actor, action: "finance.expense_deleted", entityType: "expense_record", entityId: expenseId, metadata: { amount: Number(existing.amount), category: existing.category } });
}

export async function listExpensesAdmin(filters: { category?: string; from?: string; to?: string; limit?: number; offset?: number } = {}) {
  const where: string[] = ["1=1"];
  const params: unknown[] = [];
  if (filters.category) {
    where.push("e.category = ?");
    params.push(filters.category);
  }
  where.push(...dateRangeWhere("e.incurred_at", filters.from, filters.to, params));
  const limit = Math.min(200, Math.max(1, Math.trunc(Number(filters.limit) || 50)));
  const offset = Math.max(0, Math.trunc(Number(filters.offset) || 0));
  const rows = await dbQuery<any>(
    `SELECT e.*, u.name AS created_by_name FROM expense_records e LEFT JOIN users u ON u.id = e.created_by
     WHERE ${where.join(" AND ")} ORDER BY e.incurred_at DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const count = await dbOne<{ total: number }>(`SELECT COUNT(*) AS total FROM expense_records e WHERE ${where.join(" AND ")}`, params);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      category: r.category,
      provider: r.provider ?? null,
      amount: Number(r.amount),
      currency: r.currency,
      description: r.description ?? null,
      incurredAt: r.incurred_at,
      createdBy: r.created_by ?? null,
      createdByName: r.created_by_name ?? null,
      createdAt: r.created_at,
    })),
    total: Number(count?.total ?? 0),
    limit,
    offset,
  };
}

export const EXPENSE_CATEGORY_OPTIONS = EXPENSE_CATEGORIES;

/* ───────────────────────── CSV export ───────────────────────── */

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replaceAll('"', '""')}"`;
  return text;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers.map(csvCell).join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\r\n") + "\r\n";
}

export type FinanceCsvReport = "payments" | "refunds" | "expenses" | "invoices" | "subscriptions" | "usage";

export async function exportFinanceCsv(
  actor: SessionUser,
  report: FinanceCsvReport,
  filters: { from?: string; to?: string; status?: string } = {},
): Promise<{ filename: string; content: string; rowCount: number }> {
  assertPermission(actor, "finance.view");
  const stamp = new Date().toISOString().slice(0, 10);
  let headers: string[] = [];
  let rows: unknown[][] = [];

  if (report === "payments") {
    const params: unknown[] = [];
    const where = ["1=1", ...dateRangeWhere("t.created_at", filters.from, filters.to, params)];
    if (filters.status) {
      where.push("t.status = ?");
      params.push(filters.status);
    }
    const data = await dbQuery<any>(
      `SELECT t.id, t.created_at, u.name AS user_name, u.phone AS user_phone, t.service_id, s.name_en AS service_name,
              p.tier AS package_tier, t.provider, t.provider_invoice_id, t.provider_transaction_id, t.status, t.amount, t.currency,
              t.fee, t.charged_amount, t.payment_method, t.payment_mode, i.invoice_number, t.paid_at
       FROM payment_transactions t JOIN users u ON u.id = t.user_id JOIN services s ON s.id = t.service_id
       JOIN packages p ON p.id = t.package_id LEFT JOIN invoices i ON i.payment_transaction_id = t.id
       WHERE ${where.join(" AND ")} ORDER BY t.created_at DESC LIMIT 10000`,
      params,
    );
    headers = ["Transaction ID", "Created At", "Customer", "Phone", "Service", "Package Tier", "Provider", "Provider Invoice", "Provider Transaction", "Status", "Amount", "Currency", "Fee", "Charged", "Method", "Mode", "Invoice Number", "Paid At"];
    rows = data.map((r) => [r.id, r.created_at, r.user_name, r.user_phone, `${r.service_id} (${r.service_name})`, r.package_tier ?? "", r.provider, r.provider_invoice_id, r.provider_transaction_id, r.status, r.amount, r.currency, r.fee, r.charged_amount, r.payment_method, r.payment_mode, r.invoice_number, r.paid_at]);
  } else if (report === "refunds") {
    const params: unknown[] = [];
    const where = ["1=1", ...dateRangeWhere("r.created_at", filters.from, filters.to, params)];
    if (filters.status) {
      where.push("r.status = ?");
      params.push(filters.status);
    }
    const data = await dbQuery<any>(
      `SELECT r.id, r.created_at, r.status, r.amount, t.currency, u.name AS user_name, r.user_id, r.payment_transaction_id, i.invoice_number, r.reason, r.provider_refund_id, r.processed_at
       FROM refund_records r JOIN users u ON u.id = r.user_id JOIN payment_transactions t ON t.id = r.payment_transaction_id LEFT JOIN invoices i ON i.payment_transaction_id = t.id
       WHERE ${where.join(" AND ")} ORDER BY r.created_at DESC LIMIT 10000`,
      params,
    );
    headers = ["Refund ID", "Created At", "Status", "Amount", "Currency", "Customer", "Customer ID", "Payment Transaction ID", "Invoice Number", "Reason", "Provider Refund ID", "Processed At"];
    rows = data.map((r) => [r.id, r.created_at, r.status, r.amount, r.currency, r.user_name, r.user_id, r.payment_transaction_id, r.invoice_number, r.reason, r.provider_refund_id, r.processed_at]);
  } else if (report === "expenses") {
    const params: unknown[] = [];
    const where = ["1=1", ...dateRangeWhere("e.incurred_at", filters.from, filters.to, params)];
    if (filters.status) {
      where.push("e.category = ?");
      params.push(filters.status);
    }
    const data = await dbQuery<any>(
      `SELECT e.id, e.incurred_at, e.category, e.provider, e.amount, e.currency, e.description, u.name AS created_by_name
       FROM expense_records e LEFT JOIN users u ON u.id = e.created_by WHERE ${where.join(" AND ")} ORDER BY e.incurred_at DESC LIMIT 10000`,
      params,
    );
    headers = ["Expense ID", "Incurred At", "Category", "Provider", "Amount", "Currency", "Description", "Recorded By"];
    rows = data.map((r) => [r.id, r.incurred_at, r.category, r.provider, r.amount, r.currency, r.description, r.created_by_name]);
  } else if (report === "invoices") {
    const params: unknown[] = [];
    const where = ["1=1", ...dateRangeWhere("i.issued_at", filters.from, filters.to, params)];
    if (filters.status) {
      where.push("i.status = ?");
      params.push(filters.status);
    }
    const data = await dbQuery<any>(
      `SELECT i.invoice_number, i.issued_at, i.paid_at, i.status, u.name AS user_name, i.user_id, i.subtotal, i.total, i.currency, t.id AS payment_id, t.provider, t.payment_method
       FROM invoices i JOIN users u ON u.id = i.user_id JOIN payment_transactions t ON t.id = i.payment_transaction_id
       WHERE ${where.join(" AND ")} ORDER BY i.issued_at DESC LIMIT 10000`,
      params,
    );
    headers = ["Invoice Number", "Issued At", "Paid At", "Status", "Customer", "Customer ID", "Subtotal", "Total", "Currency", "Payment ID", "Provider", "Method"];
    rows = data.map((r) => [r.invoice_number, r.issued_at, r.paid_at, r.status, r.user_name, r.user_id, r.subtotal, r.total, r.currency, r.payment_id, r.provider, r.payment_method]);
  } else if (report === "subscriptions") {
    const params: unknown[] = [];
    const where = ["1=1", ...dateRangeWhere("sub.created_at", filters.from, filters.to, params)];
    if (filters.status) {
      where.push("sub.status = ?");
      params.push(filters.status);
    }
    const data = await dbQuery<any>(
      `SELECT sub.id, sub.created_at, u.name AS user_name, sub.user_id, sub.service_id, s.name_en AS service_name, sub.status, sub.amount_paid, sub.currency,
              sub.credits_granted, sub.starts_at, sub.expires_at, p.tier, d.duration_months
       FROM subscriptions sub JOIN users u ON u.id = sub.user_id JOIN services s ON s.id = sub.service_id JOIN packages p ON p.id = sub.package_id JOIN package_durations d ON d.id = sub.package_duration_id
       WHERE ${where.join(" AND ")} ORDER BY sub.created_at DESC LIMIT 10000`,
      params,
    );
    headers = ["Subscription ID", "Created At", "Customer", "Customer ID", "Service", "Status", "Amount Paid", "Currency", "Credits Granted", "Starts At", "Expires At", "Tier", "Duration Months"];
    rows = data.map((r) => [r.id, r.created_at, r.user_name, r.user_id, `${r.service_id} (${r.service_name})`, r.status, r.amount_paid, r.currency, r.credits_granted, r.starts_at, r.expires_at, r.tier, r.duration_months]);
  } else if (report === "usage") {
    const params: unknown[] = [];
    const where = ["1=1", ...dateRangeWhere("ur.occurred_at", filters.from, filters.to, params)];
    if (filters.status) {
      where.push("ur.service_id = ?");
      params.push(filters.status);
    }
    const data = await dbQuery<any>(
      `SELECT ur.id, ur.occurred_at, u.name AS user_name, ur.user_id, ur.service_id, ur.quantity, ur.unit, ur.credits_used, ur.revenue_amount, ur.provider_cost, ur.currency, ur.reference_type, ur.reference_id, ur.status
       FROM usage_records ur JOIN users u ON u.id = ur.user_id WHERE ${where.join(" AND ")} ORDER BY ur.occurred_at DESC LIMIT 10000`,
      params,
    );
    headers = ["Usage ID", "Occurred At", "Customer", "Customer ID", "Service", "Quantity", "Unit", "Credits Used", "Revenue Attributed", "Provider Cost", "Currency", "Reference Type", "Reference ID", "Status"];
    rows = data.map((r) => [r.id, r.occurred_at, r.user_name, r.user_id, r.service_id, r.quantity, r.unit, r.credits_used, r.revenue_amount, r.provider_cost, r.currency, r.reference_type, r.reference_id, r.status]);
  } else {
    throw new AdminError(400, "INVALID_REPORT", "Unknown export report type.");
  }

  await writeAudit({ actor, action: "finance.exported", entityType: "report", entityId: report, metadata: { rowCount: rows.length, from: filters.from ?? null, to: filters.to ?? null } });
  return { filename: `ava-${report}-${stamp}.csv`, content: toCsv(headers, rows), rowCount: rows.length };
}

/* ───────────────────────── System health ───────────────────────── */

export async function adminSystemHealth() {
  const [db, counts] = await Promise.all([
    dbHealth().catch(() => ({ ok: false, latencyMs: 0 })),
    dbOne<any>(
      `SELECT
        (SELECT COUNT(*) FROM queue_jobs WHERE status = 'pending') AS pending_jobs,
        (SELECT COUNT(*) FROM queue_jobs WHERE status = 'processing') AS processing_jobs,
        (SELECT COUNT(*) FROM queue_jobs WHERE status = 'dead') AS dead_jobs,
        (SELECT COUNT(*) FROM otp_requests WHERE status IN ('queued','sent') AND expires_at <= NOW(3)) AS stale_otps,
        (SELECT COUNT(*) FROM payment_transactions WHERE status = 'pending' AND created_at < DATE_SUB(NOW(3), INTERVAL 1 DAY)) AS stale_payments`,
    ),
  ]);
  return {
    database: db,
    counts: {
      pendingJobs: Number(counts?.pending_jobs ?? 0),
      processingJobs: Number(counts?.processing_jobs ?? 0),
      deadJobs: Number(counts?.dead_jobs ?? 0),
      staleOtps: Number(counts?.stale_otps ?? 0),
      stalePayments: Number(counts?.stale_payments ?? 0),
    },
  };
}
