import { dbExec, dbOne, dbQuery, type DbExecutor } from "./db";
import { newId } from "./crypto";
import { enqueueJob } from "./queue";

export async function createNotification(
  input: { userId: string; type: string; title: string; body?: string | null; link?: string | null },
  executor?: DbExecutor,
): Promise<string> {
  const id = newId();
  await dbExec(
    `INSERT INTO notifications (id, user_id, type, title, body, link) VALUES (?, ?, ?, ?, ?, ?)`,
    [id, input.userId, input.type.slice(0, 40), input.title.slice(0, 160), input.body?.slice(0, 1000) ?? null, input.link?.slice(0, 500) ?? null],
    executor,
  );
  return id;
}

export async function listNotifications(userId: string, limit = 30) {
  const lim = Math.min(100, Math.max(1, limit));
  const rows = await dbQuery<any>("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?", [userId, lim]);
  const unread = await dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL", [userId]);
  return { rows, unread: Number(unread?.total ?? 0) };
}

export async function markNotificationRead(userId: string, notificationId: string): Promise<boolean> {
  const result = await dbExec("UPDATE notifications SET read_at = NOW(3) WHERE id = ? AND user_id = ? AND read_at IS NULL", [notificationId, userId]);
  return result.affectedRows > 0;
}

export async function markAllNotificationsRead(userId: string): Promise<number> {
  const result = await dbExec("UPDATE notifications SET read_at = NOW(3) WHERE user_id = ? AND read_at IS NULL", [userId]);
  return result.affectedRows;
}

/**
 * Queues admin alert SMS jobs for a support ticket. Message content is strictly
 * limited to ticket ID, customer ID, short issue summary, priority and error code.
 */
export async function notifySuperAdminsForTicket(
  ticket: { id: string; ticket_number: string; user_id: string; subject: string; priority: string; error_code?: string | null },
  executor?: DbExecutor,
): Promise<number> {
  const admins = await dbQuery<{ phone: string | null }>("SELECT phone FROM users WHERE role_id = 'super_admin' AND status = 'active' AND phone IS NOT NULL", [], executor);
  const envPhones = (process.env.SUPER_ADMIN_ALERT_PHONES ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const phones = [...new Set([...admins.map((a) => a.phone).filter((p): p is string => Boolean(p)), ...envPhones])];
  const issue = ticket.subject.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  const errorCode = (ticket.error_code || "NONE").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 24) || "NONE";
  const message = `AVA OTP support alert | Ticket: ${ticket.ticket_number} | Customer: ${ticket.user_id} | Priority: ${ticket.priority} | Issue: ${issue} | Error: ${errorCode}`;
  let queued = 0;
  for (const phone of phones) {
    const jobId = await enqueueJob({
      queue: "notification",
      jobType: "notification.admin_sms",
      payload: { phone, message, ticketId: ticket.id },
      priority: ticket.priority === "urgent" || ticket.priority === "high" ? 1 : 3,
      maxAttempts: 3,
      idempotencyKey: `ticket-admin-sms:${ticket.id}:${phone}`,
      executor,
    });
    if (jobId) queued += 1;
  }
  return queued;
}
