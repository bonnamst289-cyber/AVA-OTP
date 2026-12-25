import { dbExec, dbOne, dbQuery, isDuplicateKeyError, parseJsonColumn } from "./db";
import { newId } from "./crypto";
import { assertPermission, AuthError, type SessionUser } from "./auth";
import { writeAudit } from "./audit";
import { consumeRateLimit } from "./rate-limit";
import { normalizeEmail, normalizePhone, sanitizeText } from "./phone";

export class ContentError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ContentError";
    this.status = status;
    this.code = code;
  }
}

const SLUG_PATTERN = /^[a-z0-9][a-z0-9.-]{1,158}$/;
const FAQ_LANGUAGES = ["en", "bn"] as const;
const PUBLISH_STATUSES = ["published", "draft"] as const;

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 150);
}

function serializePage(row: any) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    content: parseJsonColumn<Record<string, unknown>>(row.content, {}),
    metaTitle: row.meta_title ?? null,
    metaDescription: row.meta_description ?? null,
    status: row.status,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by ?? null,
  };
}

/* ───────────────────────── Site pages ───────────────────────── */

export async function listSiteContent(options: { includeUnpublished?: boolean } = {}) {
  const rows = await dbQuery<any>(
    `SELECT * FROM site_content ${options.includeUnpublished ? "" : "WHERE status = 'published'"} ORDER BY slug`,
  );
  return rows.map(serializePage);
}

export async function getSiteContent(slug: string, options: { includeUnpublished?: boolean } = {}) {
  const row = await dbOne<any>(
    `SELECT * FROM site_content WHERE slug = ? ${options.includeUnpublished ? "" : "AND status = 'published'"} LIMIT 1`,
    [slug],
  );
  return row ? serializePage(row) : null;
}

export async function updateSiteContent(
  actor: SessionUser,
  slug: string,
  patch: {
    title?: string;
    content?: Record<string, unknown>;
    metaTitle?: string | null;
    metaDescription?: string | null;
    status?: string;
  },
): Promise<any> {
  assertPermission(actor, "site.manage");
  const normalized = String(slug ?? "").trim().toLowerCase();
  if (!SLUG_PATTERN.test(normalized)) throw new ContentError(400, "INVALID_SLUG", "Page slug is invalid.");
  if (patch.status !== undefined && !PUBLISH_STATUSES.includes(patch.status as (typeof PUBLISH_STATUSES)[number])) {
    throw new ContentError(400, "INVALID_STATUS", "Status must be published or draft.");
  }
  if (patch.title !== undefined && sanitizeText(patch.title, 200).length < 2) {
    throw new ContentError(400, "INVALID_TITLE", "Page title is required.");
  }
  if (patch.content !== undefined && (typeof patch.content !== "object" || patch.content === null || Array.isArray(patch.content))) {
    throw new ContentError(400, "INVALID_CONTENT", "Page content must be a JSON object.");
  }
  const existing = await dbOne<any>("SELECT * FROM site_content WHERE slug = ? LIMIT 1", [normalized]);
  if (!existing) {
    if (!patch.title) throw new ContentError(400, "INVALID_TITLE", "Page title is required when creating a page.");
    const id = newId();
    await dbExec(
      `INSERT INTO site_content (id, slug, title, content, meta_title, meta_description, status, updated_by)
       VALUES (?, ?, ?, CAST(? AS JSON), ?, ?, ?, ?)`,
      [
        id,
        normalized,
        sanitizeText(patch.title, 200),
        JSON.stringify(patch.content ?? {}),
        patch.metaTitle ? sanitizeText(patch.metaTitle, 200) : null,
        patch.metaDescription ? sanitizeText(patch.metaDescription, 400) : null,
        patch.status ?? "draft",
        actor.id,
      ],
    );
    await writeAudit({ actor, action: "content.page_created", entityType: "site_content", entityId: id, metadata: { slug: normalized } });
    return serializePage(await dbOne<any>("SELECT * FROM site_content WHERE id = ?", [id]));
  }

  const fields: string[] = [];
  const params: unknown[] = [];
  if (patch.title !== undefined) {
    fields.push("title = ?");
    params.push(sanitizeText(patch.title, 200));
  }
  if (patch.content !== undefined) {
    fields.push("content = CAST(? AS JSON)");
    params.push(JSON.stringify(patch.content));
  }
  if (patch.metaTitle !== undefined) {
    fields.push("meta_title = ?");
    params.push(patch.metaTitle ? sanitizeText(patch.metaTitle, 200) : null);
  }
  if (patch.metaDescription !== undefined) {
    fields.push("meta_description = ?");
    params.push(patch.metaDescription ? sanitizeText(patch.metaDescription, 400) : null);
  }
  if (patch.status !== undefined) {
    fields.push("status = ?");
    params.push(patch.status);
  }
  if (fields.length > 0) {
    fields.push("updated_by = ?");
    params.push(actor.id);
    params.push(existing.id);
    await dbExec(`UPDATE site_content SET ${fields.join(", ")} WHERE id = ?`, params);
    await writeAudit({ actor, action: "content.page_updated", entityType: "site_content", entityId: existing.id, metadata: { slug: normalized, fields: Object.keys(patch) } });
  }
  return serializePage(await dbOne<any>("SELECT * FROM site_content WHERE id = ?", [existing.id]));
}

/* ───────────────────────── FAQs ───────────────────────── */

function serializeFaq(row: any) {
  return {
    id: row.id,
    question: row.question,
    answer: row.answer,
    category: row.category,
    language: row.language,
    sortOrder: Number(row.sort_order),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listFaqs(filters: { includeUnpublished?: boolean; language?: string; category?: string } = {}) {
  const where: string[] = ["1=1"];
  const params: unknown[] = [];
  if (!filters.includeUnpublished) where.push("status = 'published'");
  if (filters.language) {
    where.push("language = ?");
    params.push(filters.language);
  }
  if (filters.category) {
    where.push("category = ?");
    params.push(filters.category);
  }
  const rows = await dbQuery<any>(`SELECT * FROM faqs WHERE ${where.join(" AND ")} ORDER BY sort_order, id LIMIT 300`, params);
  return rows.map(serializeFaq);
}

function validateFaqInput(input: { question?: string; answer?: string; category?: string; language?: string; sortOrder?: number; status?: string }): void {
  if (input.question !== undefined && sanitizeText(input.question, 500).length < 5) {
    throw new ContentError(400, "INVALID_QUESTION", "FAQ question must be at least 5 characters long.");
  }
  if (input.answer !== undefined && sanitizeText(input.answer, 5000).length < 5) {
    throw new ContentError(400, "INVALID_ANSWER", "FAQ answer must be at least 5 characters long.");
  }
  if (input.language !== undefined && !FAQ_LANGUAGES.includes(input.language as (typeof FAQ_LANGUAGES)[number])) {
    throw new ContentError(400, "INVALID_LANGUAGE", "FAQ language must be en or bn.");
  }
  if (input.status !== undefined && !PUBLISH_STATUSES.includes(input.status as (typeof PUBLISH_STATUSES)[number])) {
    throw new ContentError(400, "INVALID_STATUS", "Status must be published or draft.");
  }
}

export async function createFaq(
  actor: SessionUser,
  input: { question: string; answer: string; category?: string; language?: string; sortOrder?: number; status?: string },
): Promise<any> {
  assertPermission(actor, "site.manage");
  validateFaqInput(input);
  const id = newId();
  await dbExec(
    `INSERT INTO faqs (id, question, answer, category, language, sort_order, status) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      sanitizeText(input.question, 500),
      sanitizeText(input.answer, 5000),
      sanitizeText(input.category ?? "general", 40) || "general",
      input.language ?? "en",
      Math.max(0, Math.trunc(Number(input.sortOrder) || 0)),
      input.status ?? "published",
    ],
  );
  await writeAudit({ actor, action: "content.faq_created", entityType: "faq", entityId: id });
  return serializeFaq(await dbOne<any>("SELECT * FROM faqs WHERE id = ?", [id]));
}

export async function updateFaq(
  actor: SessionUser,
  faqId: string,
  patch: { question?: string; answer?: string; category?: string; language?: string; sortOrder?: number; status?: string },
): Promise<any> {
  assertPermission(actor, "site.manage");
  validateFaqInput(patch);
  const existing = await dbOne<any>("SELECT * FROM faqs WHERE id = ? LIMIT 1", [faqId]);
  if (!existing) throw new ContentError(404, "FAQ_NOT_FOUND", "FAQ not found.");
  const fields: string[] = [];
  const params: unknown[] = [];
  if (patch.question !== undefined) {
    fields.push("question = ?");
    params.push(sanitizeText(patch.question, 500));
  }
  if (patch.answer !== undefined) {
    fields.push("answer = ?");
    params.push(sanitizeText(patch.answer, 5000));
  }
  if (patch.category !== undefined) {
    fields.push("category = ?");
    params.push(sanitizeText(patch.category, 40) || "general");
  }
  if (patch.language !== undefined) {
    fields.push("language = ?");
    params.push(patch.language);
  }
  if (patch.sortOrder !== undefined) {
    fields.push("sort_order = ?");
    params.push(Math.max(0, Math.trunc(Number(patch.sortOrder) || 0)));
  }
  if (patch.status !== undefined) {
    fields.push("status = ?");
    params.push(patch.status);
  }
  if (fields.length > 0) {
    params.push(faqId);
    await dbExec(`UPDATE faqs SET ${fields.join(", ")} WHERE id = ?`, params);
    await writeAudit({ actor, action: "content.faq_updated", entityType: "faq", entityId: faqId, metadata: { fields: Object.keys(patch) } });
  }
  return serializeFaq(await dbOne<any>("SELECT * FROM faqs WHERE id = ?", [faqId]));
}

export async function deleteFaq(actor: SessionUser, faqId: string): Promise<void> {
  assertPermission(actor, "site.manage");
  const result = await dbExec("DELETE FROM faqs WHERE id = ?", [faqId]);
  if (result.affectedRows === 0) throw new ContentError(404, "FAQ_NOT_FOUND", "FAQ not found.");
  await writeAudit({ actor, action: "content.faq_deleted", entityType: "faq", entityId: faqId });
}

/* ───────────────────────── Announcements ───────────────────────── */

function serializeAnnouncement(row: any) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt ?? null,
    body: row.body,
    category: row.category,
    status: row.status,
    publishedAt: row.published_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAnnouncements(options: { includeUnpublished?: boolean; limit?: number } = {}) {
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(options.limit) || 20)));
  const rows = await dbQuery<any>(
    `SELECT * FROM announcements ${options.includeUnpublished ? "" : "WHERE status = 'published'"}
     ORDER BY COALESCE(published_at, created_at) DESC, id DESC LIMIT ${limit}`,
  );
  return rows.map(serializeAnnouncement);
}

export async function getAnnouncement(slug: string, options: { includeUnpublished?: boolean } = {}) {
  const row = await dbOne<any>(
    `SELECT * FROM announcements WHERE slug = ? ${options.includeUnpublished ? "" : "AND status = 'published'"} LIMIT 1`,
    [slug],
  );
  return row ? serializeAnnouncement(row) : null;
}

export async function saveAnnouncement(
  actor: SessionUser,
  input: { id?: string | null; title: string; slug?: string; excerpt?: string | null; body: string; category?: string; status?: string },
): Promise<any> {
  assertPermission(actor, "site.manage");
  const title = sanitizeText(input.title, 200);
  const body = sanitizeText(input.body, 20_000);
  if (title.length < 5) throw new ContentError(400, "INVALID_TITLE", "Title must be at least 5 characters long.");
  if (body.length < 10) throw new ContentError(400, "INVALID_BODY", "Announcement body must be at least 10 characters long.");
  const status = input.status ?? "draft";
  if (!PUBLISH_STATUSES.includes(status as (typeof PUBLISH_STATUSES)[number])) throw new ContentError(400, "INVALID_STATUS", "Status must be published or draft.");
  const slug = slugify(input.slug || title);
  if (!SLUG_PATTERN.test(slug)) throw new ContentError(400, "INVALID_SLUG", "Announcement slug is invalid.");
  const excerpt = input.excerpt ? sanitizeText(input.excerpt, 500) : null;
  const category = sanitizeText(input.category ?? "announcement", 30) || "announcement";

  if (input.id) {
    const existing = await dbOne<any>("SELECT * FROM announcements WHERE id = ? LIMIT 1", [input.id]);
    if (!existing) throw new ContentError(404, "ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
    const publishedAt = status === "published" ? existing.published_at ?? new Date() : existing.published_at;
    await dbExec(
      `UPDATE announcements SET title = ?, slug = ?, excerpt = ?, body = ?, category = ?, status = ?, published_at = ? WHERE id = ?`,
      [title, slug, excerpt, body, category, status, publishedAt, input.id],
    );
    await writeAudit({ actor, action: "content.announcement_updated", entityType: "announcement", entityId: input.id, metadata: { slug, status } });
    return serializeAnnouncement(await dbOne<any>("SELECT * FROM announcements WHERE id = ?", [input.id]));
  }

  const id = newId();
  try {
    await dbExec(
      `INSERT INTO announcements (id, title, slug, excerpt, body, category, status, published_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, title, slug, excerpt, body, category, status, status === "published" ? new Date() : null, actor.id],
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new ContentError(409, "SLUG_TAKEN", "An announcement with this slug already exists.");
    throw error;
  }
  await writeAudit({ actor, action: "content.announcement_created", entityType: "announcement", entityId: id, metadata: { slug, status } });
  return serializeAnnouncement(await dbOne<any>("SELECT * FROM announcements WHERE id = ?", [id]));
}

export async function deleteAnnouncement(actor: SessionUser, announcementId: string): Promise<void> {
  assertPermission(actor, "site.manage");
  const result = await dbExec("DELETE FROM announcements WHERE id = ?", [announcementId]);
  if (result.affectedRows === 0) throw new ContentError(404, "ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
  await writeAudit({ actor, action: "content.announcement_deleted", entityType: "announcement", entityId: announcementId });
}

/* ───────────────────────── Contact messages ───────────────────────── */

export async function submitContactMessage(input: {
  name: string;
  email: string;
  phone?: string | null;
  subject: string;
  message: string;
  ip?: string | null;
}): Promise<{ id: string }> {
  const name = sanitizeText(String(input.name ?? ""), 120);
  const email = normalizeEmail(String(input.email ?? ""));
  const subject = sanitizeText(String(input.subject ?? ""), 200);
  const message = sanitizeText(String(input.message ?? ""), 5000);
  if (name.length < 2) throw new ContentError(400, "INVALID_NAME", "Please enter your name.");
  if (!email) throw new ContentError(400, "INVALID_EMAIL", "Please enter a valid email address.");
  if (subject.length < 3) throw new ContentError(400, "INVALID_SUBJECT", "Please enter a subject.");
  if (message.length < 10) throw new ContentError(400, "INVALID_MESSAGE", "Please write a message of at least 10 characters.");
  let phone: string | null = null;
  if (input.phone && String(input.phone).trim()) {
    phone = normalizePhone(String(input.phone));
    if (!phone) throw new ContentError(400, "INVALID_PHONE", "Please enter a valid mobile number.");
  }
  const limit = await consumeRateLimit("contact", input.ip || email, 5, 600);
  if (!limit.allowed) throw new ContentError(429, "RATE_LIMITED", "Too many contact requests. Please try again later.");
  const id = newId();
  await dbExec(
    `INSERT INTO contact_messages (id, name, email, phone, subject, message, status, ip_address) VALUES (?, ?, ?, ?, ?, ?, 'new', ?)`,
    [id, name, email, phone, subject, message, input.ip?.slice(0, 64) ?? null],
  );
  return { id };
}

function assertContentOrSupport(actor: SessionUser): void {
  if (!actor.permissions.includes("site.manage") && !actor.permissions.includes("support.view")) {
    throw new AuthError(403, "FORBIDDEN", "You do not have permission to manage contact messages.");
  }
}

export async function listContactMessages(
  actor: SessionUser,
  filters: { status?: string; limit?: number; offset?: number } = {},
): Promise<{ rows: any[]; total: number; limit: number; offset: number }> {
  assertContentOrSupport(actor);
  const where: string[] = ["1=1"];
  const params: unknown[] = [];
  if (filters.status && ["new", "read", "replied", "spam", "archived"].includes(filters.status)) {
    where.push("status = ?");
    params.push(filters.status);
  }
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(filters.limit) || 25)));
  const offset = Math.max(0, Math.trunc(Number(filters.offset) || 0));
  const rows = await dbQuery<any>(`SELECT * FROM contact_messages WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`, params);
  const countRows = await dbQuery<{ total: number }>(`SELECT COUNT(*) AS total FROM contact_messages WHERE ${where.join(" AND ")}`, params);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone ?? null,
      subject: r.subject,
      message: r.message,
      status: r.status,
      ipAddress: r.ip_address ?? null,
      createdAt: r.created_at,
    })),
    total: Number(countRows[0]?.total ?? 0),
    limit,
    offset,
  };
}

export async function updateContactMessageStatus(actor: SessionUser, messageId: string, status: string): Promise<void> {
  assertContentOrSupport(actor);
  if (!["new", "read", "replied", "spam", "archived"].includes(status)) {
    throw new ContentError(400, "INVALID_STATUS", "Invalid contact message status.");
  }
  const result = await dbExec("UPDATE contact_messages SET status = ? WHERE id = ?", [status, messageId]);
  if (result.affectedRows === 0) throw new ContentError(404, "MESSAGE_NOT_FOUND", "Contact message not found.");
  await writeAudit({ actor, action: "content.contact_status_updated", entityType: "contact_message", entityId: messageId, metadata: { status } });
}
