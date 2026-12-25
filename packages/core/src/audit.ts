import { dbExec, dbQuery, type DbExecutor } from "./db";
import type { SessionUser } from "./auth";

export interface AuditInput {
  actor?: Pick<SessionUser, "id" | "roleId"> | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

/** Writes an audit record. Never pass secrets, OTP values or credentials in metadata. */
export async function writeAudit(input: AuditInput, executor?: DbExecutor): Promise<void> {
  await dbExec(
    `INSERT INTO audit_logs (user_id, actor_role, action, entity_type, entity_id, ip_address, user_agent, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))`,
    [
      input.actor?.id ?? null,
      input.actor?.roleId ?? null,
      input.action.slice(0, 100),
      input.entityType ?? null,
      input.entityId ?? null,
      input.ip ?? null,
      input.userAgent?.slice(0, 512) ?? null,
      input.metadata ? JSON.stringify(input.metadata) : null,
    ],
    executor,
  );
}

export async function listAuditLogs(filters: { action?: string; userId?: string; limit?: number; offset?: number } = {}) {
  const where: string[] = ["1=1"];
  const params: unknown[] = [];
  if (filters.action) {
    where.push("a.action LIKE ?");
    params.push(`%${filters.action}%`);
  }
  if (filters.userId) {
    where.push("a.user_id = ?");
    params.push(filters.userId);
  }
  const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
  const offset = Math.max(0, filters.offset ?? 0);
  const rows = await dbQuery(
    `SELECT a.*, u.name AS user_name, u.phone AS user_phone
     FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     WHERE ${where.join(" AND ")} ORDER BY a.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const countRow = await dbQuery<{ total: number }>(
    `SELECT COUNT(*) AS total FROM audit_logs a WHERE ${where.join(" AND ")}`,
    params,
  );
  return { rows, total: Number(countRow[0]?.total ?? 0), limit, offset };
}
