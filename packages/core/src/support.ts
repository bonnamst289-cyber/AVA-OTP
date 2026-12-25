import { dbExec, dbOne, dbQuery, isDuplicateKeyError, withTransaction, type DbExecutor } from "./db";
import { newId, randomReference } from "./crypto";
import { assertPermission, type SessionUser } from "./auth";
import { isStaffRole } from "./permissions";
import { sanitizeText } from "./phone";
import { writeAudit } from "./audit";
import { createNotification, notifySuperAdminsForTicket } from "./notifications";
import { getSetting } from "./settings";
import { completeChat } from "./adapters/ai";
import { resolveActiveAiProvider } from "./providers";

export class SupportError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "SupportError";
    this.status = status;
    this.code = code;
  }
}

export const SUPPORT_CATEGORIES = [
  "general",
  "account",
  "otp",
  "sms",
  "email",
  "calling",
  "bulk_calling",
  "chatbot",
  "billing",
  "payments",
  "api",
  "bug",
  "feature",
] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export const SUPPORT_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type SupportPriority = (typeof SUPPORT_PRIORITIES)[number];

export const SUPPORT_STATUSES = ["open", "in_progress", "waiting_customer", "escalated", "resolved", "closed"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

const PRIORITY_RANK: Record<SupportPriority, number> = { low: 0, normal: 1, high: 2, urgent: 3 };
const MAX_MESSAGE_LENGTH = 10_000;
const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
const ALLOWED_ATTACHMENT_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "text/plain",
  "application/zip",
]);

export interface SupportAttachmentInput {
  fileName: string;
  mimeType: string;
  data: Buffer;
}

export interface SupportMessageView {
  id: number;
  ticketId: string;
  senderId: string | null;
  senderType: string;
  senderName?: string | null;
  body: string;
  isInternal: boolean;
  hasAttachment: boolean;
  attachment: { name: string; mimeType: string; size: number } | null;
  createdAt: Date;
}

function isStaff(user: SessionUser): boolean {
  return isStaffRole(user.roleId);
}

function validateAttachment(input: SupportAttachmentInput): { name: string; mime: string; size: number; data: Buffer } {
  if (!input || !Buffer.isBuffer(input.data)) throw new SupportError(400, "INVALID_ATTACHMENT", "Attachment data is invalid.");
  const mime = String(input.mimeType || "").trim().toLowerCase();
  if (!ALLOWED_ATTACHMENT_MIME.has(mime)) {
    throw new SupportError(400, "UNSUPPORTED_ATTACHMENT", "Attachments must be PNG, JPEG, WebP, PDF, plain text or ZIP files.");
  }
  const size = input.data.length;
  if (size <= 0) throw new SupportError(400, "EMPTY_ATTACHMENT", "The uploaded attachment is empty.");
  if (size > MAX_ATTACHMENT_BYTES) throw new SupportError(413, "ATTACHMENT_TOO_LARGE", "Attachments are limited to 2 MB.");
  const base = String(input.fileName || "attachment").replace(/^.*[\\/]/, "").replace(/[^\w.\-() ]+/g, "_").trim();
  const name = (base || "attachment").slice(0, 255);
  return { name, mime, size, data: input.data };
}

function priorityRank(priority: string): number {
  return PRIORITY_RANK[priority as SupportPriority] ?? 1;
}

function serializeMessage(row: any): SupportMessageView {
  const view: SupportMessageView = {
    id: Number(row.id),
    ticketId: row.ticket_id,
    senderId: row.sender_id ?? null,
    senderType: row.sender_type,
    body: row.body,
    isInternal: Boolean(row.is_internal),
    hasAttachment: Boolean(row.attachment_name),
    attachment: row.attachment_name
      ? { name: row.attachment_name, mimeType: row.attachment_mime || "application/octet-stream", size: Number(row.attachment_size || 0) }
      : null,
    createdAt: row.created_at,
  };
  if (row.sender_name !== undefined) view.senderName = row.sender_name ?? null;
  return view;
}

function serializeTicket(row: any) {
  return {
    id: row.id,
    ticketNumber: row.ticket_number,
    userId: row.user_id,
    projectId: row.project_id ?? null,
    subject: row.subject,
    category: row.category,
    priority: row.priority,
    status: row.status,
    source: row.source,
    assignedTo: row.assigned_to ?? null,
    assignedToName: row.assigned_to_name ?? null,
    aiSummary: row.ai_summary ?? null,
    errorCode: row.error_code ?? null,
    resolvedAt: row.resolved_at ?? null,
    closedAt: row.closed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    requesterName: row.requester_name,
    requesterPhone: row.requester_phone,
    requesterEmail: row.requester_email,
    projectName: row.project_name ?? null,
    messageCount: row.message_count !== undefined ? Number(row.message_count) : undefined,
    lastMessageAt: row.last_message_at ?? undefined,
  };
}

async function insertMessage(
  ex: DbExecutor,
  input: {
    ticketId: string;
    senderId: string | null;
    senderType: "developer" | "staff" | "system";
    body: string;
    internal?: boolean;
    attachment?: { name: string; mime: string; size: number; data: Buffer } | null;
  },
): Promise<number> {
  const result = await dbExec(
    `INSERT INTO support_messages
       (ticket_id, sender_id, sender_type, body, is_internal, attachment_name, attachment_mime, attachment_size, attachment_data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.ticketId,
      input.senderId,
      input.senderType,
      input.body,
      input.internal ? 1 : 0,
      input.attachment?.name ?? null,
      input.attachment?.mime ?? null,
      input.attachment?.size ?? null,
      input.attachment?.data ?? null,
    ],
    ex,
  );
  return Number(result.insertId);
}

/* ───────────────────────── AI & rules triage ───────────────────────── */

export interface TriageResult {
  summary: string;
  category: SupportCategory;
  priority: SupportPriority;
  escalate: boolean;
  source: "ai" | "rules";
}

const CATEGORY_HINTS: [SupportCategory, RegExp][] = [
  ["payments", /\b(payment|uddoktapay|checkout|bkash|nagad|rocket|refund|charged|invoice|transaction)\b/i],
  ["billing", /\b(billing|credit|credits|package|price|pricing|subscription|expire[ds]?|renew)\b/i],
  ["email", /\b(email otp|smtp|mail|inbox)\b/i],
  ["sms", /\b(sms|text message|bulksms|sender ?id)\b/i],
  ["calling", /\b(calling otp|voice otp|phone call|call status|cdr)\b/i],
  ["bulk_calling", /\b(campaign|bulk call|bulk calling|contact list|csv|suppression)\b/i],
  ["chatbot", /\b(chatbot|widget|knowledge base|ai answer|handover)\b/i],
  ["api", /\b(api|endpoint|webhook|secret key|status ?code|401|403|429|500)\b/i],
  ["account", /\b(login|sign ?in|account|suspended|password|google)\b/i],
  ["bug", /\b(bug|crash|broken|not working|stopped working|error)\b/i],
];

const URGENT_PATTERN = /\b(security|breach|hacked|data loss|lost data|double charge|double charged|charged twice|production down|server down|outage|unauthori[sz]ed|urgent|emergency|escalate|super admin)\b/i;
const HIGH_PATTERN = /\b(not working|failed|failure|blocked|cannot|can't|unable|refund|missing|deducted|stuck|rejected|expired|no answer)\b/i;

function ruleTriage(subject: string, body: string): TriageResult {
  const text = `${subject}\n${body}`;
  let category: SupportCategory = "general";
  for (const [candidate, pattern] of CATEGORY_HINTS) {
    if (pattern.test(text)) {
      category = candidate;
      break;
    }
  }
  let priority: SupportPriority = "normal";
  if (URGENT_PATTERN.test(text)) priority = "urgent";
  else if (HIGH_PATTERN.test(text)) priority = "high";
  const escalate = priority === "urgent" || /\b(escalate|super admin|human|manager|legal)\b/i.test(text);
  const clean = subject.replace(/\s+/g, " ").trim().slice(0, 90);
  const summary = `Customer reports: ${clean}. Category ${category}; priority ${priority}.`;
  return { summary: summary.slice(0, 1000), category, priority, escalate, source: "rules" };
}

function parseAiTriage(content: string, fallback: TriageResult): TriageResult | null {
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const data = JSON.parse(match[0]) as Record<string, unknown>;
    const category = SUPPORT_CATEGORIES.includes(String(data.category) as SupportCategory)
      ? (String(data.category) as SupportCategory)
      : fallback.category;
    const priority = SUPPORT_PRIORITIES.includes(String(data.priority) as SupportPriority)
      ? (String(data.priority) as SupportPriority)
      : fallback.priority;
    const summary = sanitizeText(String(data.summary ?? fallback.summary), 1000);
    if (!summary) return null;
    return {
      summary,
      category,
      priority,
      escalate: Boolean(data.escalate) || fallback.escalate,
      source: "ai",
    };
  } catch {
    return null;
  }
}

async function aiTriage(subject: string, body: string, fallback: TriageResult): Promise<TriageResult> {
  try {
    const provider = await resolveActiveAiProvider();
    if (provider === "mock" || provider === "mock_ai") return fallback;
    const result = await completeChat({
      preferredProvider: provider,
      temperature: 0,
      maxOutputTokens: 220,
      messages: [
        {
          role: "system",
          content:
            "You triage support tickets for AVA OTP, a developer API platform (Email OTP, SMS OTP, Calling OTP, Bulk Calling, AI Chatbot). Reply with ONLY compact JSON: {\"category\": string, \"priority\": \"low\"|\"normal\"|\"high\"|\"urgent\", \"escalate\": boolean, \"summary\": string}. category must be one of: " +
            SUPPORT_CATEGORIES.join(", ") + ". summary must be under 300 characters and must not contain secrets.",
        },
        { role: "user", content: `Subject: ${subject}\nMessage: ${body.slice(0, 2000)}` },
      ],
    });
    return parseAiTriage(result.content, fallback) ?? fallback;
  } catch {
    return fallback;
  }
}

async function notifyEscalation(ticket: any): Promise<void> {
  const enabled = await getSetting<boolean>("support.auto_notify_super_admin", true);
  if (!enabled) return;
  await notifySuperAdminsForTicket({
    id: ticket.id,
    ticket_number: ticket.ticket_number,
    user_id: ticket.user_id,
    subject: ticket.subject,
    priority: ticket.priority,
    error_code: ticket.error_code,
  }).catch(() => 0);
  const admins = await dbQuery<{ id: string }>("SELECT id FROM users WHERE role_id = 'super_admin' AND status = 'active'");
  for (const admin of admins) {
    await createNotification({
      userId: admin.id,
      type: "support_escalation",
      title: `Ticket ${ticket.ticket_number} escalated`,
      body: `${ticket.subject}`.slice(0, 400),
      link: `/admin/support/${ticket.id}`,
    }).catch(() => undefined);
  }
}

async function applyTriage(ticketId: string, input: { subject: string; body: string }, options: { escalate: boolean; initial: boolean }): Promise<TriageResult | null> {
  const fallback = ruleTriage(input.subject, input.body);
  const triage = await aiTriage(input.subject, input.body, fallback);
  const ticket = await dbOne<any>("SELECT * FROM support_tickets WHERE id = ? LIMIT 1", [ticketId]);
  if (!ticket) return null;
  if (["resolved", "closed"].includes(ticket.status) && !options.initial) return triage;

  const nextPriority =
    priorityRank(triage.priority) > priorityRank(ticket.priority) ? triage.priority : ticket.priority;
  const nextCategory = options.initial || ticket.category === "general" ? triage.category : ticket.category;
  const shouldEscalate =
    options.escalate || triage.escalate || nextPriority === "urgent";
  let nextStatus = ticket.status;
  if (nextStatus === "open" || nextStatus === "in_progress") {
    nextStatus = shouldEscalate ? "escalated" : nextStatus;
  }
  if (nextStatus === "waiting_customer" && shouldEscalate) nextStatus = "escalated";

  const newlyEscalated = nextStatus === "escalated" && ticket.status !== "escalated";
  await dbExec(
    `UPDATE support_tickets SET ai_summary = ?, category = ?, priority = ?, status = ? WHERE id = ?`,
    [triage.summary.slice(0, 1000), nextCategory, nextPriority, nextStatus, ticketId],
  );
  if (newlyEscalated) {
    const updated = await dbOne<any>("SELECT * FROM support_tickets WHERE id = ? LIMIT 1", [ticketId]);
    if (updated) await notifyEscalation(updated);
  }
  return triage;
}

/* ───────────────────────── Developer & shared queries ───────────────────────── */

export async function createSupportTicket(
  user: SessionUser,
  input: {
    subject: string;
    message: string;
    category?: string;
    priority?: string;
    projectId?: string | null;
    errorCode?: string | null;
    attachment?: SupportAttachmentInput | null;
  },
): Promise<{ ticket: any; message: SupportMessageView; triage: TriageResult | null }> {
  assertPermission(user, "support.request");
  const subject = sanitizeText(String(input.subject ?? ""), 200);
  if (subject.length < 5) throw new SupportError(400, "INVALID_SUBJECT", "Subject must be at least 5 characters long.");
  const body = sanitizeText(String(input.message ?? ""), MAX_MESSAGE_LENGTH);
  if (body.length < 10 && !input.attachment) throw new SupportError(400, "INVALID_MESSAGE", "Describe the issue in at least 10 characters.");
  const category = SUPPORT_CATEGORIES.includes(String(input.category ?? "general") as SupportCategory)
    ? (String(input.category) as SupportCategory)
    : "general";
  const priority = SUPPORT_PRIORITIES.includes(String(input.priority ?? "normal") as SupportPriority)
    ? (String(input.priority) as SupportPriority)
    : "normal";
  if (priority === "urgent") {
    // Developers may flag urgency, but only staff can mark a ticket urgent.
    throw new SupportError(400, "INVALID_PRIORITY", "Choose low, normal or high priority. Staff will review urgent issues.");
  }
  let projectId: string | null = null;
  if (input.projectId) {
    const project = await dbOne<{ id: string }>(
      "SELECT id FROM projects WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1",
      [input.projectId, user.id],
    );
    if (!project) throw new SupportError(404, "PROJECT_NOT_FOUND", "The selected project was not found.");
    projectId = project.id;
  }
  const attachment = input.attachment ? validateAttachment(input.attachment) : null;
  const errorCode = input.errorCode ? sanitizeText(input.errorCode, 80).replace(/[^A-Za-z0-9_.:-]/g, "") : null;

  let ticketId = "";
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidateId = newId();
    const ticketNumber = randomReference("TKT-", 8);
    try {
      await withTransaction(async (conn) => {
        const ex = conn as unknown as DbExecutor;
        await dbExec(
          `INSERT INTO support_tickets (id, ticket_number, user_id, project_id, subject, category, priority, status, source, error_code)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'open', 'developer', ?)`,
          [candidateId, ticketNumber, user.id, projectId, subject, category, priority, errorCode],
          ex,
        );
        await insertMessage(ex, {
          ticketId: candidateId,
          senderId: user.id,
          senderType: "developer",
          body: body || "(attachment only)",
          attachment,
        });
        await dbExec("UPDATE support_tickets SET updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?", [candidateId], ex);
      });
      ticketId = candidateId;
      break;
    } catch (error) {
      if (!isDuplicateKeyError(error) || attempt === 4) throw error;
    }
  }

  await writeAudit({
    actor: user,
    action: "support.ticket_created",
    entityType: "support_ticket",
    entityId: ticketId,
    metadata: { category, priority, projectId, hasAttachment: Boolean(attachment) },
  });

  let triage: TriageResult | null = null;
  try {
    triage = await applyTriage(ticketId, { subject, body }, { escalate: false, initial: true });
  } catch {
    triage = null;
  }

  const ticket = await dbOne<any>(
    `SELECT t.*, u.name AS requester_name, u.phone AS requester_phone, u.email AS requester_email, p.name AS project_name,
            (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id AND m.is_internal = 0) AS message_count
     FROM support_tickets t JOIN users u ON u.id = t.user_id LEFT JOIN projects p ON p.id = t.project_id
     WHERE t.id = ? LIMIT 1`,
    [ticketId],
  );
  const message = await dbOne<any>(
    `SELECT m.*, u.name AS sender_name FROM support_messages m LEFT JOIN users u ON u.id = m.sender_id
     WHERE m.ticket_id = ? AND m.sender_id = ? ORDER BY m.id ASC LIMIT 1`,
    [ticketId, user.id],
  );
  return { ticket: serializeTicket(ticket), message: serializeMessage(message), triage };
}

export async function listSupportTickets(
  user: SessionUser,
  filters: { status?: string; priority?: string; category?: string; assignedTo?: string; search?: string; limit?: number; offset?: number } = {},
): Promise<{ rows: any[]; total: number; limit: number; offset: number }> {
  const staff = isStaff(user);
  if (staff) assertPermission(user, "support.view");
  else assertPermission(user, "support.request");
  const where: string[] = ["1=1"];
  const params: unknown[] = [];
  if (!staff) {
    where.push("t.user_id = ?");
    params.push(user.id);
  }
  if (filters.status) {
    if (!SUPPORT_STATUSES.includes(filters.status as SupportStatus)) throw new SupportError(400, "INVALID_STATUS", "Invalid ticket status filter.");
    where.push("t.status = ?");
    params.push(filters.status);
  }
  if (filters.priority) {
    if (!SUPPORT_PRIORITIES.includes(filters.priority as SupportPriority)) throw new SupportError(400, "INVALID_PRIORITY", "Invalid priority filter.");
    where.push("t.priority = ?");
    params.push(filters.priority);
  }
  if (filters.category) {
    if (!SUPPORT_CATEGORIES.includes(filters.category as SupportCategory)) throw new SupportError(400, "INVALID_CATEGORY", "Invalid category filter.");
    where.push("t.category = ?");
    params.push(filters.category);
  }
  if (staff && filters.assignedTo) {
    if (filters.assignedTo === "unassigned") where.push("t.assigned_to IS NULL");
    else {
      where.push("t.assigned_to = ?");
      params.push(filters.assignedTo);
    }
  }
  const search = sanitizeText(filters.search ?? "", 120);
  if (search) {
    where.push("(t.subject LIKE ? OR t.ticket_number LIKE ? OR u.name LIKE ? OR u.phone LIKE ?)");
    const like = `%${search}%`;
    params.push(like, like, like, like);
  }
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(filters.limit) || 25)));
  const offset = Math.max(0, Math.trunc(Number(filters.offset) || 0));
  const baseFrom = `FROM support_tickets t
    JOIN users u ON u.id = t.user_id
    LEFT JOIN users a ON a.id = t.assigned_to
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE ${where.join(" AND ")}`;
  const rows = await dbQuery<any>(
    `SELECT t.*, u.name AS requester_name, u.phone AS requester_phone, u.email AS requester_email,
            a.name AS assigned_to_name, p.name AS project_name,
            (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id AND m.is_internal = 0) AS message_count,
            (SELECT MAX(m.created_at) FROM support_messages m WHERE m.ticket_id = t.id) AS last_message_at
     ${baseFrom}
     ORDER BY FIELD(t.status, 'escalated','open','in_progress','waiting_customer','resolved','closed'), FIELD(t.priority, 'urgent','high','normal','low'), t.updated_at DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const countRows = await dbQuery<{ total: number }>(`SELECT COUNT(*) AS total ${baseFrom}`, params);
  return { rows: rows.map(serializeTicket), total: Number(countRows[0]?.total ?? 0), limit, offset };
}

export async function getSupportTicketDetail(user: SessionUser, ticketId: string): Promise<any> {
  const staff = isStaff(user);
  if (staff) assertPermission(user, "support.view");
  else assertPermission(user, "support.request");
  const ticket = await dbOne<any>(
    `SELECT t.*, u.name AS requester_name, u.phone AS requester_phone, u.email AS requester_email,
            a.name AS assigned_to_name, p.name AS project_name
     FROM support_tickets t
     JOIN users u ON u.id = t.user_id
     LEFT JOIN users a ON a.id = t.assigned_to
     LEFT JOIN projects p ON p.id = t.project_id
     WHERE t.id = ? LIMIT 1`,
    [ticketId],
  );
  if (!ticket) throw new SupportError(404, "TICKET_NOT_FOUND", "Support ticket not found.");
  if (!staff && ticket.user_id !== user.id) throw new SupportError(404, "TICKET_NOT_FOUND", "Support ticket not found.");
  const messageRows = await dbQuery<any>(
    `SELECT m.*, u.name AS sender_name, u.role_id AS sender_role
     FROM support_messages m LEFT JOIN users u ON u.id = m.sender_id
     WHERE m.ticket_id = ? ${staff ? "" : "AND m.is_internal = 0"}
     ORDER BY m.id ASC`,
    [ticketId],
  );
  return {
    ticket: serializeTicket(ticket),
    messages: messageRows.map(serializeMessage),
    canManage: staff && user.permissions.includes("support.manage"),
    isStaff: staff,
  };
}

export async function getSupportAttachment(
  user: SessionUser,
  ticketId: string,
  messageId: number,
): Promise<{ fileName: string; mimeType: string; data: Buffer }> {
  const staff = isStaff(user);
  if (staff) assertPermission(user, "support.view");
  else assertPermission(user, "support.request");
  const row = await dbOne<any>(
    `SELECT m.attachment_name, m.attachment_mime, m.attachment_data, m.is_internal, t.user_id
     FROM support_messages m JOIN support_tickets t ON t.id = m.ticket_id
     WHERE m.id = ? AND m.ticket_id = ? LIMIT 1`,
    [Math.trunc(Number(messageId) || 0), ticketId],
  );
  if (!row || !row.attachment_name || !row.attachment_data) throw new SupportError(404, "ATTACHMENT_NOT_FOUND", "Attachment not found.");
  if (!staff && (row.user_id !== user.id || Boolean(row.is_internal))) {
    throw new SupportError(404, "ATTACHMENT_NOT_FOUND", "Attachment not found.");
  }
  return { fileName: row.attachment_name, mimeType: row.attachment_mime || "application/octet-stream", data: Buffer.from(row.attachment_data) };
}

export async function addSupportMessage(
  user: SessionUser,
  ticketId: string,
  input: { body?: string; internal?: boolean; attachment?: SupportAttachmentInput | null },
): Promise<{ message: SupportMessageView; ticket: any; triage: TriageResult | null }> {
  const staff = isStaff(user);
  if (staff) assertPermission(user, "support.manage");
  else assertPermission(user, "support.request");
  const body = sanitizeText(String(input.body ?? ""), MAX_MESSAGE_LENGTH);
  const attachment = input.attachment ? validateAttachment(input.attachment) : null;
  if (!body && !attachment) throw new SupportError(400, "EMPTY_MESSAGE", "Write a message or attach a file.");
  const internal = staff && Boolean(input.internal);

  const ticket = await dbOne<any>("SELECT * FROM support_tickets WHERE id = ? LIMIT 1", [ticketId]);
  if (!ticket) throw new SupportError(404, "TICKET_NOT_FOUND", "Support ticket not found.");
  if (!staff && ticket.user_id !== user.id) throw new SupportError(404, "TICKET_NOT_FOUND", "Support ticket not found.");
  if (!staff && ["resolved", "closed"].includes(ticket.status)) {
    throw new SupportError(409, "TICKET_CLOSED", "This ticket is closed. Open a new ticket or ask support to reopen it.");
  }

  let messageId = 0;
  await withTransaction(async (conn) => {
    const ex = conn as unknown as DbExecutor;
    const locked = await dbOne<any>("SELECT * FROM support_tickets WHERE id = ? LIMIT 1 FOR UPDATE", [ticketId], ex);
    if (!locked) throw new SupportError(404, "TICKET_NOT_FOUND", "Support ticket not found.");
    messageId = await insertMessage(ex, {
      ticketId,
      senderId: user.id,
      senderType: staff ? "staff" : "developer",
      body: body || "(attachment only)",
      internal,
      attachment,
    });
    if (!internal) {
      if (staff) {
        if (locked.status === "resolved" || locked.status === "closed") {
          await dbExec(
            "UPDATE support_tickets SET status = 'in_progress', resolved_at = NULL, closed_at = NULL WHERE id = ?",
            [ticketId],
            ex,
          );
        } else if (locked.status !== "escalated") {
          await dbExec("UPDATE support_tickets SET status = 'waiting_customer' WHERE id = ?", [ticketId], ex);
        }
      } else if (locked.status === "waiting_customer" || locked.status === "resolved") {
        await dbExec("UPDATE support_tickets SET status = 'open', resolved_at = NULL WHERE id = ? AND status IN ('waiting_customer','resolved')", [ticketId], ex);
      }
    }
    await dbExec("UPDATE support_tickets SET updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?", [ticketId], ex);
  });

  if (!internal) {
    if (staff && ticket.user_id !== user.id) {
      await createNotification({
        userId: ticket.user_id,
        type: "support_reply",
        title: `Support replied to ${ticket.ticket_number}`,
        body: (body || "Support sent an attachment.").slice(0, 400),
        link: `/dashboard/support/${ticket.id}`,
      }).catch(() => undefined);
    }
    if (!staff && ticket.assigned_to && ticket.assigned_to !== user.id) {
      await createNotification({
        userId: ticket.assigned_to,
        type: "support_customer_reply",
        title: `Customer replied to ${ticket.ticket_number}`,
        body: (body || "Customer sent an attachment.").slice(0, 400),
        link: `/admin/support/${ticket.id}`,
      }).catch(() => undefined);
    }
  }

  await writeAudit({
    actor: user,
    action: internal ? "support.internal_note_added" : "support.message_added",
    entityType: "support_ticket",
    entityId: ticketId,
    metadata: { messageId, hasAttachment: Boolean(attachment) },
  });

  let triage: TriageResult | null = null;
  if (!staff && !internal) {
    try {
      triage = await applyTriage(ticketId, { subject: ticket.subject, body }, { escalate: false, initial: false });
    } catch {
      triage = null;
    }
  }

  const messageRow = await dbOne<any>(
    "SELECT m.*, u.name AS sender_name FROM support_messages m LEFT JOIN users u ON u.id = m.sender_id WHERE m.id = ? LIMIT 1",
    [messageId],
  );
  const updated = await dbOne<any>("SELECT * FROM support_tickets WHERE id = ? LIMIT 1", [ticketId]);
  return { message: serializeMessage(messageRow), ticket: serializeTicket(updated), triage };
}

export async function updateSupportTicket(
  actor: SessionUser,
  ticketId: string,
  patch: {
    status?: string;
    priority?: string;
    category?: string;
    assignedTo?: string | null;
    projectId?: string | null;
    subject?: string;
  },
): Promise<any> {
  assertPermission(actor, "support.manage");
  if (patch.status !== undefined && !SUPPORT_STATUSES.includes(patch.status as SupportStatus)) {
    throw new SupportError(400, "INVALID_STATUS", "Invalid ticket status.");
  }
  if (patch.priority !== undefined && !SUPPORT_PRIORITIES.includes(patch.priority as SupportPriority)) {
    throw new SupportError(400, "INVALID_PRIORITY", "Invalid ticket priority.");
  }
  if (patch.category !== undefined && !SUPPORT_CATEGORIES.includes(patch.category as SupportCategory)) {
    throw new SupportError(400, "INVALID_CATEGORY", "Invalid ticket category.");
  }
  if (patch.assignedTo) {
    const assignee = await dbOne<{ id: string; role_id: string; status: string }>("SELECT id, role_id, status FROM users WHERE id = ? LIMIT 1", [patch.assignedTo]);
    if (!assignee || assignee.status !== "active" || !isStaffRole(assignee.role_id)) {
      throw new SupportError(400, "INVALID_ASSIGNEE", "Tickets can only be assigned to active staff members.");
    }
  }

  const before = await dbOne<any>("SELECT * FROM support_tickets WHERE id = ? LIMIT 1", [ticketId]);
  if (!before) throw new SupportError(404, "TICKET_NOT_FOUND", "Support ticket not found.");

  const fields: string[] = [];
  const params: unknown[] = [];
  const set = (column: string, value: unknown) => {
    fields.push(`${column} = ?`);
    params.push(value);
  };
  if (patch.subject !== undefined) {
    const subject = sanitizeText(patch.subject, 200);
    if (subject.length < 5) throw new SupportError(400, "INVALID_SUBJECT", "Subject must be at least 5 characters long.");
    set("subject", subject);
  }
  if (patch.status !== undefined) {
    set("status", patch.status);
    if (patch.status === "resolved") {
      set("resolved_at", new Date());
      set("closed_at", null);
    } else if (patch.status === "closed") {
      set("closed_at", new Date());
      if (!before.resolved_at) set("resolved_at", new Date());
    } else if (patch.status === "open" || patch.status === "in_progress" || patch.status === "waiting_customer" || patch.status === "escalated") {
      set("resolved_at", null);
      set("closed_at", null);
    }
  }
  if (patch.priority !== undefined) set("priority", patch.priority);
  if (patch.category !== undefined) set("category", patch.category);
  if (patch.assignedTo !== undefined) set("assigned_to", patch.assignedTo || null);
  if (patch.projectId !== undefined) set("project_id", patch.projectId || null);
  if (fields.length > 0) {
    params.push(ticketId);
    await dbExec(`UPDATE support_tickets SET ${fields.join(", ")}, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?`, params);
  }

  const after = await dbOne<any>("SELECT * FROM support_tickets WHERE id = ? LIMIT 1", [ticketId]);
  await writeAudit({
    actor,
    action: "support.ticket_updated",
    entityType: "support_ticket",
    entityId: ticketId,
    metadata: {
      fields: Object.keys(patch).filter((k) => (patch as Record<string, unknown>)[k] !== undefined),
      fromStatus: before.status,
      toStatus: after?.status,
    },
  });

  if (after) {
    const becameEscalated = after.status === "escalated" && before.status !== "escalated";
    const becameUrgent = after.priority === "urgent" && before.priority !== "urgent";
    if (becameEscalated || (becameUrgent && ["open", "in_progress", "waiting_customer"].includes(after.status))) {
      if (after.status !== "escalated" && becameUrgent) {
        await dbExec("UPDATE support_tickets SET status = 'escalated' WHERE id = ?", [ticketId]);
        after.status = "escalated";
      }
      await notifyEscalation(after);
    }
    if (after.status === "resolved" && before.status !== "resolved") {
      await createNotification({
        userId: after.user_id,
        type: "support_resolved",
        title: `Ticket ${after.ticket_number} resolved`,
        body: "Support has marked your ticket as resolved. Reply if you still need help.",
        link: `/dashboard/support/${after.id}`,
      }).catch(() => undefined);
    }
    if (after.status === "closed" && before.status !== "closed") {
      await createNotification({
        userId: after.user_id,
        type: "support_closed",
        title: `Ticket ${after.ticket_number} closed`,
        body: "This support ticket has been closed. Open a new ticket if you need further help.",
        link: `/dashboard/support/${after.id}`,
      }).catch(() => undefined);
    }
  }
  return serializeTicket(after);
}

export async function retriageSupportTicket(actor: SessionUser, ticketId: string): Promise<TriageResult | null> {
  assertPermission(actor, "support.manage");
  const ticket = await dbOne<any>("SELECT * FROM support_tickets WHERE id = ? LIMIT 1", [ticketId]);
  if (!ticket) throw new SupportError(404, "TICKET_NOT_FOUND", "Support ticket not found.");
  const lastMessage = await dbOne<any>(
    "SELECT body FROM support_messages WHERE ticket_id = ? AND is_internal = 0 ORDER BY id DESC LIMIT 1",
    [ticketId],
  );
  const result = await applyTriage(ticketId, { subject: ticket.subject, body: lastMessage?.body ?? "" }, { escalate: true, initial: false });
  await writeAudit({ actor, action: "support.retriaged", entityType: "support_ticket", entityId: ticketId, metadata: { source: result?.source ?? "none" } });
  return result;
}

export async function getSupportStats(): Promise<{
  byStatus: Record<string, number>;
  byPriority: Record<string, number>;
  open: number;
  escalated: number;
  unassigned: number;
  total: number;
}> {
  const rows = await dbQuery<any>("SELECT status, priority, assigned_to FROM support_tickets");
  const byStatus: Record<string, number> = {};
  const byPriority: Record<string, number> = {};
  let unassigned = 0;
  for (const row of rows) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    byPriority[row.priority] = (byPriority[row.priority] ?? 0) + 1;
    if (!row.assigned_to && ["open", "in_progress", "escalated", "waiting_customer"].includes(row.status)) unassigned += 1;
  }
  return {
    byStatus,
    byPriority,
    open: rows.filter((r) => ["open", "in_progress", "escalated", "waiting_customer"].includes(r.status)).length,
    escalated: byStatus.escalated ?? 0,
    unassigned,
    total: rows.length,
  };
}
