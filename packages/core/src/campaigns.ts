import { createHash } from "node:crypto";
import { dbExec, dbOne, dbQuery, parseJsonColumn, withTransaction, type DbExecutor } from "./db";
import { newId, sha256Hex } from "./crypto";
import { ConfigurationError } from "./env";
import { normalizePhone, sanitizeText, maskPhone } from "./phone";
import { getEntitlement, releaseReservedCredits, reserveCredits, settleReservedCredits } from "./billing";
import { enqueueJob, JobPermanentError } from "./queue";
import { emitWebhookEvent } from "./webhooks";
import { createNotification } from "./notifications";
import { writeAudit } from "./audit";
import { voiceTransportMode } from "./providers";
import { fetchVoiceCallStatus, initiateVoiceCall, type VoiceCallStatus } from "./adapters/voice";
import type { SessionUser } from "./auth";

export class CampaignError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "CampaignError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function exOf(conn: unknown): DbExecutor {
  return conn as DbExecutor;
}

export const CAMPAIGN_TYPES = ["promotional", "transactional", "reminder", "survey"] as const;
export const CAMPAIGN_ASSET_MIME_TYPES = [
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/mp4",
  "audio/aac",
  "audio/webm",
] as const;
export const MAX_ASSET_BYTES = 8 * 1024 * 1024;

/* ───────────────────────── Timezone & quiet hours ───────────────────────── */

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function parseTimeToMinutes(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function minutesInTimezone(timezone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return (hour % 24) * 60 + minute;
}

export function isInQuietHours(timezone: string, start: string | null, end: string | null, at: Date = new Date()): boolean {
  if (!start || !end) return false;
  const s = parseTimeToMinutes(start);
  const e = parseTimeToMinutes(end);
  if (s === null || e === null || s === e) return false;
  const current = minutesInTimezone(timezone, at);
  if (s < e) return current >= s && current < e;
  return current >= s || current < e;
}

/** Returns the next timestamp (UTC Date) at which quiet hours end. */
export function nextQuietHoursEnd(timezone: string, start: string | null, end: string | null, at: Date = new Date()): Date {
  if (!isInQuietHours(timezone, start, end, at)) return at;
  for (let i = 1; i <= 24 * 60 + 2; i += 1) {
    // Align to the next whole minute rather than the current second.
    const candidate = new Date(at.getTime() + i * 60_000);
    if (!isInQuietHours(timezone, start, end, candidate)) return candidate;
  }
  return new Date(at.getTime() + 24 * 3600_000);
}

/* ───────────────────────── Public shapes & queries ───────────────────────── */

export function publicCampaign(row: any, stats?: { pending: number; calling: number; completed: number; failed: number; suppressed: number; skipped: number; cancelled: number; total: number }) {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    campaignType: row.campaign_type,
    assetId: row.asset_id,
    assetFileName: row.asset_file_name ?? null,
    status: row.status,
    scheduledAt: row.scheduled_at,
    timezone: row.timezone,
    quietHoursStart: typeof row.quiet_hours_start === "string" ? row.quiet_hours_start.slice(0, 5) : row.quiet_hours_start,
    quietHoursEnd: typeof row.quiet_hours_end === "string" ? row.quiet_hours_end.slice(0, 5) : row.quiet_hours_end,
    maxRetries: Number(row.max_retries),
    maxConcurrent: Number(row.max_concurrent),
    consentConfirmed: Boolean(row.consent_confirmed),
    consentText: row.consent_text,
    totalContacts: Number(row.total_contacts),
    processedContacts: Number(row.processed_contacts),
    completedCalls: Number(row.completed_calls),
    failedCalls: Number(row.failed_calls),
    billableCalls: Number(row.billable_calls),
    startedAt: row.started_at,
    pausedAt: row.paused_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(stats ? { contactStats: stats } : {}),
  };
}

async function contactStats(campaignId: string, executor?: DbExecutor) {
  const rows = await dbQuery<{ status: string; count: number }>(
    "SELECT status, COUNT(*) AS count FROM campaign_contacts WHERE campaign_id = ? GROUP BY status",
    [campaignId],
    executor,
  );
  const stats = { pending: 0, calling: 0, completed: 0, failed: 0, suppressed: 0, skipped: 0, cancelled: 0, total: 0 };
  for (const r of rows) {
    const count = Number(r.count);
    stats.total += count;
    if (r.status in stats) (stats as any)[r.status] = count;
  }
  return stats;
}

async function recalcCampaignCounters(campaignId: string, ex: DbExecutor): Promise<void> {
  await dbExec(
    `UPDATE bulk_campaigns c
     SET c.total_contacts = (SELECT COUNT(*) FROM campaign_contacts WHERE campaign_id = c.id),
         c.completed_calls = (SELECT COUNT(*) FROM campaign_contacts WHERE campaign_id = c.id AND status = 'completed'),
         c.billable_calls = (SELECT COUNT(*) FROM campaign_contacts WHERE campaign_id = c.id AND status = 'completed'),
         c.failed_calls = (SELECT COUNT(*) FROM campaign_contacts WHERE campaign_id = c.id AND status = 'failed'),
         c.processed_contacts = (SELECT COUNT(*) FROM campaign_contacts WHERE campaign_id = c.id AND status IN ('completed','failed','skipped','suppressed','cancelled'))
     WHERE c.id = ?`,
    [campaignId],
    ex,
  );
}

async function campaignLog(campaignId: string, level: "info" | "warn" | "error", event: string, message: string, metadata?: Record<string, unknown>, ex?: DbExecutor): Promise<void> {
  await dbExec(
    "INSERT INTO campaign_logs (campaign_id, level, event, message, metadata) VALUES (?, ?, ?, ?, CAST(? AS JSON))",
    [campaignId, level, event.slice(0, 60), sanitizeText(message, 500), JSON.stringify(metadata ?? {})],
    ex,
  );
}

function getOwnedCampaign(campaignId: string, userId: string, ex?: DbExecutor) {
  return dbOne<any>(
    `SELECT c.*, a.file_name AS asset_file_name
     FROM bulk_campaigns c LEFT JOIN campaign_assets a ON a.id = c.asset_id
     WHERE c.id = ? AND c.user_id = ? LIMIT 1`,
    [campaignId, userId],
    ex,
  );
}

async function assertOwnedProject(userId: string, projectId: string | null | undefined): Promise<string | null> {
  if (!projectId) return null;
  const project = await dbOne<{ id: string }>("SELECT id FROM projects WHERE id = ? AND user_id = ? AND deleted_at IS NULL", [projectId, userId]);
  if (!project) throw new CampaignError(404, "PROJECT_NOT_FOUND", "Project not found.");
  return project.id;
}

async function verifyAssetOwned(userId: string, assetId: string | null | undefined): Promise<string | null> {
  if (!assetId) return null;
  const asset = await dbOne<{ id: string }>("SELECT id FROM campaign_assets WHERE id = ? AND user_id = ? LIMIT 1", [assetId, userId]);
  if (!asset) throw new CampaignError(404, "ASSET_NOT_FOUND", "Audio asset not found.");
  return asset.id;
}

function normalizeTimeField(value: string | null | undefined, field: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  const minutes = parseTimeToMinutes(String(value));
  if (minutes === null) throw new CampaignError(400, "INVALID_TIME", `${field} must use 24-hour HH:MM format.`);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00`;
}

function parseOptionalDate(value: string | Date | null | undefined, field: string): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new CampaignError(400, "INVALID_DATE", `${field} is not a valid date.`);
  return date;
}

/* ───────────────────────── Audio assets ───────────────────────── */

export async function saveCampaignAsset(user: SessionUser, input: { fileName: string; mimeType: string; data: Buffer }): Promise<any> {
  const fileName = sanitizeText(String(input.fileName ?? ""), 255).replace(/[\\/]/g, "_");
  if (!fileName) throw new CampaignError(400, "INVALID_FILE_NAME", "Audio file name is required.");
  const mimeType = String(input.mimeType ?? "").toLowerCase().split(";")[0].trim();
  if (!(CAMPAIGN_ASSET_MIME_TYPES as readonly string[]).includes(mimeType)) {
    throw new CampaignError(400, "INVALID_AUDIO_TYPE", "Upload an audio file (MP3, WAV, OGG, MP4/M4A, AAC or WebM).");
  }
  if (!Buffer.isBuffer(input.data) || input.data.length === 0) throw new CampaignError(400, "EMPTY_FILE", "The uploaded audio file is empty.");
  if (input.data.length > MAX_ASSET_BYTES) throw new CampaignError(413, "FILE_TOO_LARGE", "Audio files must be 8 MB or smaller.");
  const id = newId();
  const sha256 = createHash("sha256").update(input.data).digest("hex");
  await dbExec(
    "INSERT INTO campaign_assets (id, user_id, file_name, mime_type, size_bytes, sha256, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [id, user.id, fileName, mimeType, input.data.length, sha256, input.data],
  );
  await writeAudit({ actor: user, action: "campaign_asset.uploaded", entityType: "campaign_asset", entityId: id, metadata: { mimeType, sizeBytes: input.data.length } });
  return { id, fileName, mimeType, sizeBytes: input.data.length, sha256, createdAt: new Date() };
}

export async function listCampaignAssets(userId: string, limit = 100) {
  const lim = Math.min(200, Math.max(1, limit));
  return dbQuery<any>(
    "SELECT id, file_name, mime_type, size_bytes, sha256, created_at FROM campaign_assets WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
    [userId, lim],
  );
}

export async function getCampaignAssetForUser(userId: string, assetId: string): Promise<{ id: string; fileName: string; mimeType: string; sizeBytes: number; data: Buffer } | null> {
  const row = await dbOne<any>("SELECT id, file_name, mime_type, size_bytes, data FROM campaign_assets WHERE id = ? AND user_id = ? LIMIT 1", [assetId, userId]);
  if (!row) return null;
  return { id: row.id, fileName: row.file_name, mimeType: row.mime_type, sizeBytes: Number(row.size_bytes), data: row.data as Buffer };
}

export async function deleteCampaignAsset(user: SessionUser, assetId: string): Promise<void> {
  const asset = await dbOne<any>("SELECT id, file_name FROM campaign_assets WHERE id = ? AND user_id = ?", [assetId, user.id]);
  if (!asset) throw new CampaignError(404, "ASSET_NOT_FOUND", "Audio asset not found.");
  const used = await dbOne<{ id: string }>("SELECT id FROM bulk_campaigns WHERE asset_id = ? AND user_id = ? LIMIT 1", [assetId, user.id]);
  if (used) throw new CampaignError(409, "ASSET_IN_USE", "This audio asset is attached to a campaign and cannot be deleted.");
  await dbExec("DELETE FROM campaign_assets WHERE id = ? AND user_id = ?", [assetId, user.id]);
  await writeAudit({ actor: user, action: "campaign_asset.deleted", entityType: "campaign_asset", entityId: assetId });
}

/* ───────────────────────── CSV & contacts ───────────────────────── */

function parseCsvRows(text: string, maxRows: number): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  let rowCount = 0;
  const source = text.replace(/^\uFEFF/, "");
  const pushField = () => {
    row.push(field.trim());
    field = "";
  };
  const pushRow = () => {
    pushField();
    if (row.some((c) => c !== "")) {
      rows.push(row);
      rowCount += 1;
      if (rowCount > maxRows) throw new CampaignError(400, "TOO_MANY_ROWS", `A single import is limited to ${maxRows} contacts. Split the CSV into smaller files.`);
    }
    row = [];
  };
  while (i < source.length) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === "," || ch === "\t" || ch === ";") {
      pushField();
      i += 1;
      continue;
    }
    if (ch === "\r") {
      if (source[i + 1] === "\n") i += 1;
      pushRow();
      i += 1;
      continue;
    }
    if (ch === "\n") {
      pushRow();
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (inQuotes) throw new CampaignError(400, "INVALID_CSV", "CSV contains an unclosed quoted field.");
  if (field.length > 0 || row.length > 0) pushRow();
  return rows;
}

export interface ParsedContact {
  name: string | null;
  phone: string;
  consent: "confirmed" | "revoked" | "unknown";
  consentSource: string | null;
}

function normalizeConsent(value: string | undefined): "confirmed" | "revoked" | "unknown" {
  if (!value) return "unknown";
  const v = value.trim().toLowerCase();
  if (["yes", "y", "1", "true", "confirmed", "opt_in", "opt-in", "subscribed", "consent"].includes(v)) return "confirmed";
  if (["no", "n", "0", "false", "revoked", "opt_out", "opt-out", "unsubscribed", "stopped"].includes(v)) return "revoked";
  return "unknown";
}

function normalizeHeader(value: string): string {
  return value.toLowerCase().trim().replace(/[\s-]+/g, "_");
}

export function parseContactsCsv(csvText: string, maxRows = 10000): { rows: ParsedContact[]; invalidRows: number } {
  if (typeof csvText !== "string" || !csvText.trim()) throw new CampaignError(400, "EMPTY_CSV", "CSV file is empty.");
  if (csvText.length > 3_000_000) throw new CampaignError(413, "CSV_TOO_LARGE", "CSV file is too large.");
  const table = parseCsvRows(csvText, maxRows + 1);
  if (table.length === 0) throw new CampaignError(400, "EMPTY_CSV", "CSV file does not contain any contacts.");

  const phoneAliases = ["phone", "mobile", "number", "phone_number", "mobile_number", "msisdn", "whatsapp", "contact_number"];
  const nameAliases = ["name", "full_name", "fullname", "contact_name", "first_name"];
  const consentAliases = ["consent", "consent_status", "opt_in", "optin", "subscribed", "consent_source"];
  const headerCells = table[0].map(normalizeHeader);
  const phoneIndex = headerCells.findIndex((h) => phoneAliases.includes(h));
  const hasHeader = phoneIndex >= 0;
  const nameIndex = hasHeader ? headerCells.findIndex((h) => nameAliases.includes(h)) : -1;
  const consentIndex = hasHeader ? headerCells.findIndex((h) => consentAliases.includes(h)) : -1;
  const sourceIndex = hasHeader ? headerCells.findIndex((h) => h === "consent_source" || h === "source") : -1;

  const dataRows = hasHeader ? table.slice(1) : table;
  if (dataRows.length === 0) throw new CampaignError(400, "EMPTY_CSV", "CSV file does not contain any contact rows.");

  const rows: ParsedContact[] = [];
  let invalidRows = 0;
  for (const cells of dataRows) {
    let name: string | null = null;
    let phoneRaw = "";
    let consentRaw: string | undefined;
    let consentSource: string | null = null;

    if (hasHeader) {
      phoneRaw = cells[phoneIndex] ?? "";
      name = nameIndex >= 0 ? sanitizeText(cells[nameIndex] ?? "", 160) || null : null;
      consentRaw = consentIndex >= 0 ? cells[consentIndex] : undefined;
      consentSource = sourceIndex >= 0 ? sanitizeText(cells[sourceIndex] ?? "", 255) || null : null;
    } else if (cells.length === 1) {
      phoneRaw = cells[0];
    } else {
      const second = normalizePhone(cells[1] ?? "");
      const first = normalizePhone(cells[0] ?? "");
      if (second) {
        phoneRaw = cells[1];
        name = sanitizeText(cells[0] ?? "", 160) || null;
      } else if (first) {
        phoneRaw = cells[0];
        name = sanitizeText(cells[1] ?? "", 160) || null;
      } else {
        phoneRaw = cells[1] || cells[0] || "";
        name = sanitizeText(cells[0] ?? "", 160) || null;
      }
    }

    const phone = normalizePhone(phoneRaw);
    if (!phone) {
      invalidRows += 1;
      continue;
    }
    rows.push({ name, phone, consent: normalizeConsent(consentRaw), consentSource: consentRaw ? sanitizeText(consentSource ?? `csv:${consentRaw}`, 255) : consentSource });
  }
  if (rows.length === 0) throw new CampaignError(400, "NO_VALID_CONTACTS", "No valid phone numbers were found in this CSV.");
  return { rows, invalidRows };
}

export async function importCampaignContacts(user: SessionUser, campaignId: string, csvText: string): Promise<{
  imported: number;
  duplicates: number;
  invalid: number;
  suppressed: number;
  revoked: number;
  totalContacts: number;
}> {
  const { rows, invalidRows } = parseContactsCsv(csvText);
  const unique = new Map<string, ParsedContact>();
  let duplicates = 0;
  for (const row of rows) {
    if (unique.has(row.phone)) duplicates += 1;
    else unique.set(row.phone, row);
  }

  return withTransaction(async (conn) => {
    const ex = exOf(conn);
    const campaign = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? AND user_id = ? FOR UPDATE", [campaignId, user.id], ex);
    if (!campaign) throw new CampaignError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
    if (campaign.status !== "draft") throw new CampaignError(409, "CAMPAIGN_NOT_EDITABLE", "Contacts can only be imported while the campaign is in draft.");

    const suppressedRows = await dbQuery<{ phone: string }>("SELECT phone FROM suppression_list WHERE user_id = ?", [user.id], ex);
    const suppressed = new Set(suppressedRows.map((r) => r.phone));

    let imported = 0;
    let suppressedCount = 0;
    let revokedCount = 0;
    let duplicateDb = duplicates;
    for (const contact of unique.values()) {
      const isSuppressed = suppressed.has(contact.phone) || contact.consent === "revoked";
      const contactStatus = isSuppressed ? "suppressed" : "pending";
      if (isSuppressed) suppressedCount += 1;
      if (contact.consent === "revoked") {
        revokedCount += 1;
        await dbExec(
          "INSERT IGNORE INTO suppression_list (id, user_id, phone, reason, source) VALUES (?, ?, ?, 'revoked_consent', ?)",
          [newId(), user.id, contact.phone, `campaign:${campaignId}`],
          ex,
        );
      }
      const result = await dbExec(
        `INSERT IGNORE INTO campaign_contacts (id, campaign_id, user_id, name, phone, consent_status, consent_source, consent_at, status, last_error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId(), campaignId, user.id, contact.name, contact.phone, contact.consent, contact.consentSource,
          contact.consent === "confirmed" ? new Date() : null, contactStatus,
          isSuppressed ? (contact.consent === "revoked" ? "Consent revoked" : "Suppressed contact") : null,
        ],
        ex,
      );
      if (result.affectedRows > 0) imported += 1;
      else duplicateDb += 1;
    }
    await recalcCampaignCounters(campaignId, ex);
    await campaignLog(campaignId, "info", "contacts_imported", `Imported ${imported} contacts (${duplicateDb} duplicates skipped, ${suppressedCount} suppressed, ${invalidRows} invalid rows)`, { imported, duplicates: duplicateDb, suppressed: suppressedCount, revoked: revokedCount, invalid: invalidRows }, ex);
    await writeAudit({ actor: user, action: "campaign.contacts_imported", entityType: "campaign", entityId: campaignId, metadata: { imported, duplicates: duplicateDb, suppressed: suppressedCount, invalid: invalidRows } }, ex);
    const total = await dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM campaign_contacts WHERE campaign_id = ?", [campaignId], ex);
    return { imported, duplicates: duplicateDb, invalid: invalidRows, suppressed: suppressedCount, revoked: revokedCount, totalContacts: Number(total?.total ?? 0) };
  });
}

export async function listCampaignContacts(userId: string, campaignId: string, filters: { status?: string; search?: string; limit?: number; offset?: number } = {}) {
  const campaign = await dbOne<{ id: string }>("SELECT id FROM bulk_campaigns WHERE id = ? AND user_id = ?", [campaignId, userId]);
  if (!campaign) throw new CampaignError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
  const limit = Math.min(200, Math.max(1, Math.round(filters.limit ?? 50)));
  const offset = Math.max(0, Math.round(filters.offset ?? 0));
  const where = ["campaign_id = ?"];
  const params: unknown[] = [campaignId];
  if (filters.status) {
    where.push("status = ?");
    params.push(filters.status);
  }
  if (filters.search) {
    const term = `%${String(filters.search).slice(0, 60).replace(/[%_]/g, "")}%`;
    where.push("(phone LIKE ? OR name LIKE ?)");
    params.push(term, term);
  }
  const rows = await dbQuery<any>(
    `SELECT cc.id, cc.name, cc.phone, cc.consent_status, cc.consent_source, cc.consent_at, cc.status, cc.attempts, cc.last_error, cc.created_at, cc.updated_at,
            (SELECT COUNT(*) FROM voice_call_logs v WHERE v.campaign_contact_id = cc.id) AS call_attempts
     FROM campaign_contacts cc WHERE ${where.join(" AND ")} ORDER BY cc.created_at ASC, cc.id ASC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const totalRows = await dbOne<{ total: number }>(`SELECT COUNT(*) AS total FROM campaign_contacts WHERE ${where.join(" AND ")}`, params);
  return { items: rows.map((r) => ({ id: r.id, name: r.name, phone: r.phone, consentStatus: r.consent_status, consentSource: r.consent_source, consentAt: r.consent_at, status: r.status, attempts: Number(r.attempts), callAttempts: Number(r.call_attempts), lastError: r.last_error, createdAt: r.created_at, updatedAt: r.updated_at })), total: Number(totalRows?.total ?? 0), limit, offset };
}

export async function removeCampaignContact(user: SessionUser, campaignId: string, contactId: string): Promise<void> {
  await withTransaction(async (conn) => {
    const ex = exOf(conn);
    const campaign = await dbOne<any>("SELECT id, status FROM bulk_campaigns WHERE id = ? AND user_id = ? FOR UPDATE", [campaignId, user.id], ex);
    if (!campaign) throw new CampaignError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
    if (campaign.status !== "draft") throw new CampaignError(409, "CAMPAIGN_NOT_EDITABLE", "Contacts can only be removed while the campaign is in draft.");
    const result = await dbExec("DELETE FROM campaign_contacts WHERE id = ? AND campaign_id = ? AND user_id = ?", [contactId, campaignId, user.id], ex);
    if (result.affectedRows === 0) throw new CampaignError(404, "CONTACT_NOT_FOUND", "Contact not found.");
    await recalcCampaignCounters(campaignId, ex);
  });
}

/* ───────────────────────── Suppression list ───────────────────────── */

export async function listSuppressionNumbers(userId: string, limit = 200) {
  const lim = Math.min(1000, Math.max(1, limit));
  return dbQuery<any>("SELECT id, phone, reason, source, created_at FROM suppression_list WHERE user_id = ? ORDER BY created_at DESC LIMIT ?", [userId, lim]);
}

export async function addSuppressionNumber(user: SessionUser, input: { phone: string; reason?: string; source?: string }): Promise<{ id: string; phone: string; affectedContacts: number }> {
  const phone = normalizePhone(String(input.phone ?? ""));
  if (!phone) throw new CampaignError(400, "INVALID_PHONE", "Enter a valid phone number.");
  const reason = sanitizeText(input.reason || "opt_out", 30).replace(/[^a-z_]/gi, "") || "opt_out";
  const source = input.source ? sanitizeText(input.source, 120) : "manual";
  return withTransaction(async (conn) => {
    const ex = exOf(conn);
    await dbExec(
      `INSERT INTO suppression_list (id, user_id, phone, reason, source) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE reason = VALUES(reason), source = VALUES(source)`,
      [newId(), user.id, phone, reason, source],
      ex,
    );
    const row = await dbOne<{ id: string }>("SELECT id FROM suppression_list WHERE user_id = ? AND phone = ?", [user.id, phone], ex);
    const campaigns = await dbQuery<{ campaign_id: string }>(
      "SELECT DISTINCT campaign_id FROM campaign_contacts WHERE user_id = ? AND phone = ? AND status = 'pending'",
      [user.id, phone],
      ex,
    );
    const result = await dbExec(
      "UPDATE campaign_contacts SET status = 'suppressed', last_error = 'Added to suppression list' WHERE user_id = ? AND phone = ? AND status = 'pending'",
      [user.id, phone],
      ex,
    );
    for (const c of campaigns) await recalcCampaignCounters(c.campaign_id, ex);
    await writeAudit({ actor: user, action: "suppression.added", entityType: "suppression_entry", entityId: row?.id ?? phone, metadata: { reason } }, ex);
    return { id: row?.id ?? "", phone, affectedContacts: result.affectedRows };
  });
}

export async function removeSuppressionNumber(user: SessionUser, entryId: string): Promise<void> {
  const result = await dbExec("DELETE FROM suppression_list WHERE id = ? AND user_id = ?", [entryId, user.id]);
  if (result.affectedRows === 0) throw new CampaignError(404, "SUPPRESSION_NOT_FOUND", "Suppression entry not found.");
  await writeAudit({ actor: user, action: "suppression.removed", entityType: "suppression_entry", entityId: entryId });
}

/* ───────────────────────── Campaign CRUD ───────────────────────── */

export interface CampaignInput {
  name?: string;
  projectId?: string | null;
  campaignType?: string;
  timezone?: string;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
  maxRetries?: number;
  maxConcurrent?: number;
  consentConfirmed?: boolean;
  consentText?: string | null;
  assetId?: string | null;
  scheduledAt?: string | Date | null;
}

function validateCampaignFields(input: CampaignInput, existing?: any) {
  const name = input.name !== undefined ? sanitizeText(String(input.name), 160) : existing?.name;
  if (!name || name.length < 2) throw new CampaignError(400, "INVALID_NAME", "Campaign name must be at least 2 characters.");
  const campaignType = input.campaignType !== undefined ? String(input.campaignType) : existing?.campaign_type ?? "promotional";
  if (!(CAMPAIGN_TYPES as readonly string[]).includes(campaignType)) throw new CampaignError(400, "INVALID_CAMPAIGN_TYPE", "Invalid campaign type.");
  const timezone = input.timezone !== undefined ? String(input.timezone).trim() : existing?.timezone ?? "Asia/Dhaka";
  if (!isValidTimezone(timezone)) throw new CampaignError(400, "INVALID_TIMEZONE", "Provide a valid IANA timezone such as Asia/Dhaka.");
  const quietStart = input.quietHoursStart !== undefined ? normalizeTimeField(input.quietHoursStart, "quietHoursStart") : existing?.quiet_hours_start ?? null;
  const quietEnd = input.quietHoursEnd !== undefined ? normalizeTimeField(input.quietHoursEnd, "quietHoursEnd") : existing?.quiet_hours_end ?? null;
  if ((quietStart && !quietEnd) || (!quietStart && quietEnd)) throw new CampaignError(400, "INCOMPLETE_QUIET_HOURS", "Set both quiet hours start and end, or leave both empty.");
  if (quietStart && quietEnd && quietStart === quietEnd) throw new CampaignError(400, "INVALID_QUIET_HOURS", "Quiet hours start and end must be different.");
  const maxRetries = input.maxRetries !== undefined ? Number(input.maxRetries) : Number(existing?.max_retries ?? 2);
  if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > 5) throw new CampaignError(400, "INVALID_MAX_RETRIES", "Max retries must be an integer between 0 and 5.");
  const maxConcurrent = input.maxConcurrent !== undefined ? Number(input.maxConcurrent) : Number(existing?.max_concurrent ?? 5);
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 50) throw new CampaignError(400, "INVALID_MAX_CONCURRENT", "Max concurrent calls must be an integer between 1 and 50.");
  const consentConfirmed = input.consentConfirmed !== undefined ? Boolean(input.consentConfirmed) : Boolean(existing?.consent_confirmed);
  const consentText = input.consentText !== undefined ? (input.consentText ? sanitizeText(String(input.consentText), 500) || null : null) : existing?.consent_text ?? null;
  const scheduledAt = input.scheduledAt !== undefined ? parseOptionalDate(input.scheduledAt, "scheduledAt") : existing?.scheduled_at ? new Date(existing.scheduled_at) : null;
  return { name, campaignType, timezone, quietStart, quietEnd, maxRetries, maxConcurrent, consentConfirmed, consentText, scheduledAt };
}

export async function createCampaign(user: SessionUser, input: CampaignInput): Promise<any> {
  const fields = validateCampaignFields(input);
  const projectId = await assertOwnedProject(user.id, input.projectId);
  const assetId = await verifyAssetOwned(user.id, input.assetId);
  const id = newId();
  await dbExec(
    `INSERT INTO bulk_campaigns (id, user_id, project_id, name, campaign_type, asset_id, status, scheduled_at, timezone, quiet_hours_start, quiet_hours_end,
       max_retries, max_concurrent, consent_confirmed, consent_text)
     VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, user.id, projectId, fields.name, fields.campaignType, assetId, fields.scheduledAt, fields.timezone, fields.quietStart, fields.quietEnd, fields.maxRetries, fields.maxConcurrent, fields.consentConfirmed ? 1 : 0, fields.consentText],
  );
  await campaignLog(id, "info", "created", "Campaign created in draft", {}, undefined);
  await writeAudit({ actor: user, action: "campaign.created", entityType: "campaign", entityId: id, metadata: { campaignType: fields.campaignType } });
  return getCampaignForUser(user.id, id);
}

export async function updateCampaign(user: SessionUser, campaignId: string, input: CampaignInput): Promise<any> {
  await withTransaction(async (conn) => {
    const ex = exOf(conn);
    const existing = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? AND user_id = ? FOR UPDATE", [campaignId, user.id], ex);
    if (!existing) throw new CampaignError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
    if (existing.status !== "draft") throw new CampaignError(409, "CAMPAIGN_NOT_EDITABLE", "Only draft campaigns can be edited.");
    const fields = validateCampaignFields(input, existing);
    const projectId = input.projectId !== undefined ? await assertOwnedProject(user.id, input.projectId) : existing.project_id;
    const assetId = input.assetId !== undefined ? await verifyAssetOwned(user.id, input.assetId) : existing.asset_id;
    await dbExec(
      `UPDATE bulk_campaigns SET project_id = ?, name = ?, campaign_type = ?, asset_id = ?, scheduled_at = ?, timezone = ?, quiet_hours_start = ?, quiet_hours_end = ?,
         max_retries = ?, max_concurrent = ?, consent_confirmed = ?, consent_text = ? WHERE id = ?`,
      [projectId, fields.name, fields.campaignType, assetId, fields.scheduledAt, fields.timezone, fields.quietStart, fields.quietEnd, fields.maxRetries, fields.maxConcurrent, fields.consentConfirmed ? 1 : 0, fields.consentText, campaignId],
      ex,
    );
    await campaignLog(campaignId, "info", "updated", "Draft campaign settings updated", {}, ex);
    await writeAudit({ actor: user, action: "campaign.updated", entityType: "campaign", entityId: campaignId }, ex);
  });
  return getCampaignForUser(user.id, campaignId);
}

export async function deleteCampaign(user: SessionUser, campaignId: string): Promise<void> {
  const existing = await dbOne<any>("SELECT id, status FROM bulk_campaigns WHERE id = ? AND user_id = ?", [campaignId, user.id]);
  if (!existing) throw new CampaignError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
  if (!["draft", "cancelled"].includes(existing.status)) throw new CampaignError(409, "CAMPAIGN_NOT_DELETABLE", "Only draft or cancelled campaigns can be deleted.");
  await dbExec("DELETE FROM bulk_campaigns WHERE id = ? AND user_id = ?", [campaignId, user.id]);
  await writeAudit({ actor: user, action: "campaign.deleted", entityType: "campaign", entityId: campaignId });
}

export async function getCampaignForUser(userId: string, campaignId: string): Promise<any> {
  const row = await getOwnedCampaign(campaignId, userId);
  if (!row) throw new CampaignError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
  return publicCampaign(row, await contactStats(campaignId));
}

export async function listCampaigns(userId: string, filters: { status?: string; projectId?: string; limit?: number; offset?: number } = {}) {
  const limit = Math.min(100, Math.max(1, Math.round(filters.limit ?? 20)));
  const offset = Math.max(0, Math.round(filters.offset ?? 0));
  const where = ["c.user_id = ?"];
  const params: unknown[] = [userId];
  if (filters.status) {
    where.push("c.status = ?");
    params.push(filters.status);
  }
  if (filters.projectId) {
    where.push("c.project_id = ?");
    params.push(filters.projectId);
  }
  const rows = await dbQuery<any>(
    `SELECT c.*, a.file_name AS asset_file_name FROM bulk_campaigns c LEFT JOIN campaign_assets a ON a.id = c.asset_id
     WHERE ${where.join(" AND ")} ORDER BY c.created_at DESC, c.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const totalRows = await dbOne<{ total: number }>(`SELECT COUNT(*) AS total FROM bulk_campaigns c WHERE ${where.join(" AND ")}`, params);
  const items = [];
  for (const row of rows) items.push(publicCampaign(row, await contactStats(row.id)));
  return { items, total: Number(totalRows?.total ?? 0), limit, offset };
}

export async function getCampaignLogs(userId: string, campaignId: string, limit = 100) {
  const campaign = await dbOne<{ id: string }>("SELECT id FROM bulk_campaigns WHERE id = ? AND user_id = ?", [campaignId, userId]);
  if (!campaign) throw new CampaignError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
  const lim = Math.min(200, Math.max(1, limit));
  const rows = await dbQuery<any>("SELECT id, level, event, message, metadata, created_at FROM campaign_logs WHERE campaign_id = ? ORDER BY id DESC LIMIT ?", [campaignId, lim]);
  return rows.map((r) => ({ ...r, metadata: parseJsonColumn<Record<string, unknown>>(r.metadata, {}) }));
}

/* ───────────────────────── Lifecycle ───────────────────────── */

function assertVoiceProviderUsable(): "mock" {
  try {
    const mode = voiceTransportMode();
    if (mode === "agni") {
      throw new CampaignError(503, "VOICE_PROVIDER_BLOCKED", "Live Agni Systems calling is blocked until official API documentation, credentials, call status/CDR details and resale authorization are verified.");
    }
    return mode;
  } catch (error) {
    if (error instanceof CampaignError) throw error;
    if (error instanceof ConfigurationError) throw new CampaignError(503, "VOICE_PROVIDER_UNAVAILABLE", error.message);
    throw error;
  }
}

function targetTimestampBucket(ms: number): number {
  return Math.floor(ms / 1000);
}

async function enqueueCampaignDispatch(campaignId: string, delayMs = 0, executor?: DbExecutor): Promise<void> {
  const target = Date.now() + Math.max(0, delayMs);
  const key = `campaign_dispatch:${campaignId}:${targetTimestampBucket(target)}`;
  try {
    await enqueueJob({
      queue: "campaign",
      jobType: "campaign.dispatch",
      payload: { campaignId },
      priority: 4,
      maxAttempts: 3,
      idempotencyKey: key,
      availableAt: delayMs > 0 ? new Date(target) : null,
      executor,
    });
  } catch {
    // Dispatch scheduling is best-effort; the scheduler loop also advances running campaigns.
  }
}

/** Cancels queued (not yet initiated) calls and restores their contacts. Caller holds DB transaction. */
async function cancelQueuedCampaignCalls(campaignId: string, ex: DbExecutor, target: "pending" | "cancelled", reason: string): Promise<number> {
  const logs = await dbQuery<any>("SELECT * FROM voice_call_logs WHERE campaign_id = ? AND status = 'queued' FOR UPDATE", [campaignId], ex);
  for (const log of logs) {
    await releaseReservedCredits(
      {
        userId: log.user_id,
        serviceId: "bulk_calling",
        amount: 1,
        referenceType: "campaign_call",
        referenceId: log.id,
        description: `Released reservation for ${reason === "paused" ? "paused" : "cancelled"} campaign call`,
      },
      ex,
    );
    await dbExec(
      "UPDATE voice_call_logs SET status = 'cancelled', error_code = ?, error_message = ?, provider_payload = CAST(? AS JSON), ended_at = NOW(3) WHERE id = ?",
      [target === "cancelled" ? "CAMPAIGN_CANCELLED" : "CAMPAIGN_PAUSED", `Call ${target === "cancelled" ? "cancelled" : "paused"} before initiation`, JSON.stringify({ reason }), log.id],
      ex,
    );
    if (log.campaign_contact_id) {
      await dbExec(
        `UPDATE campaign_contacts SET status = ?, attempts = GREATEST(attempts - 1, 0), last_error = ? WHERE id = ? AND status = 'calling'`,
        [target, target === "cancelled" ? "Campaign cancelled" : "Campaign paused before call", log.campaign_contact_id],
        ex,
      );
    }
  }
  return logs.length;
}

export async function launchCampaign(user: SessionUser, campaignId: string): Promise<any> {
  assertVoiceProviderUsable();
  const result = await withTransaction(async (conn) => {
    const ex = exOf(conn);
    const campaign = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? AND user_id = ? FOR UPDATE", [campaignId, user.id], ex);
    if (!campaign) throw new CampaignError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
    if (campaign.status !== "draft") throw new CampaignError(409, "CAMPAIGN_NOT_DRAFT", "Only draft campaigns can be launched.");
    if (!campaign.consent_confirmed || !campaign.consent_text || String(campaign.consent_text).trim().length < 10) {
      throw new CampaignError(400, "CONSENT_REQUIRED", "Confirm that every contact has consented to receive these calls and describe the consent basis before launching.");
    }
    if (!campaign.asset_id) throw new CampaignError(400, "ASSET_REQUIRED", "Upload and attach an audio asset before launching the campaign.");
    const asset = await dbOne<{ id: string }>("SELECT id FROM campaign_assets WHERE id = ? AND user_id = ?", [campaign.asset_id, user.id], ex);
    if (!asset) throw new CampaignError(400, "ASSET_REQUIRED", "The attached audio asset no longer exists. Upload a new asset before launching.");
    const pending = await dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM campaign_contacts WHERE campaign_id = ? AND status = 'pending'", [campaignId], ex);
    if (Number(pending?.total ?? 0) === 0) throw new CampaignError(400, "NO_CONTACTS", "Import at least one callable contact before launching.");
    const entitlement = await getEntitlement(user.id, "bulk_calling", ex);
    if (!entitlement.subscribed) throw new CampaignError(402, "SUBSCRIPTION_REQUIRED", "An active Bulk Calling package is required to launch campaigns.");
    if (!entitlement.balance || !entitlement.balance.active) throw new CampaignError(402, "BALANCE_EXPIRED", "Your Bulk Calling balance is not active. Renew the package to continue.");
    if (entitlement.balance.creditsRemaining <= 0) throw new CampaignError(402, "INSUFFICIENT_CREDITS", "Add credits to your Bulk Calling balance before launching this campaign.");
    const planConcurrency = Number(entitlement.subscription?.max_concurrent_jobs ?? 0);
    if (planConcurrency > 0 && Number(campaign.max_concurrent) > planConcurrency) {
      throw new CampaignError(403, "CONCURRENCY_LIMIT_EXCEEDED", `Your package allows at most ${planConcurrency} concurrent calls. Lower maxConcurrent or upgrade the package.`);
    }
    const now = new Date();
    let status = "running";
    let scheduledAt = campaign.scheduled_at ? new Date(campaign.scheduled_at) : null;
    if (scheduledAt && scheduledAt.getTime() > now.getTime()) {
      status = "scheduled";
    } else if (isInQuietHours(campaign.timezone, campaign.quiet_hours_start, campaign.quiet_hours_end, now)) {
      status = "scheduled";
      scheduledAt = nextQuietHoursEnd(campaign.timezone, campaign.quiet_hours_start, campaign.quiet_hours_end, now);
    } else {
      scheduledAt = null;
    }
    await dbExec(
      "UPDATE bulk_campaigns SET status = ?, scheduled_at = ?, started_at = CASE WHEN ? = 'running' THEN COALESCE(started_at, NOW(3)) ELSE started_at END, paused_at = NULL, completed_at = NULL, cancelled_at = NULL WHERE id = ?",
      [status, scheduledAt, status, campaignId],
      ex,
    );
    await campaignLog(campaignId, "info", "launched", status === "running" ? "Campaign launched and queued for dispatch" : `Campaign scheduled for ${scheduledAt?.toISOString() ?? "later"}`, { status, scheduledAt }, ex);
    await writeAudit({ actor: user, action: "campaign.launched", entityType: "campaign", entityId: campaignId, metadata: { status } }, ex);
    if (status === "running") await enqueueCampaignDispatch(campaignId, 0, ex);
    return { status };
  });
  return getCampaignForUser(user.id, campaignId);
}

export async function pauseCampaign(user: SessionUser, campaignId: string): Promise<any> {
  await withTransaction(async (conn) => {
    const ex = exOf(conn);
    const campaign = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? AND user_id = ? FOR UPDATE", [campaignId, user.id], ex);
    if (!campaign) throw new CampaignError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
    if (!["running", "scheduled"].includes(campaign.status)) throw new CampaignError(409, "CAMPAIGN_NOT_ACTIVE", "Only running or scheduled campaigns can be paused.");
    await dbExec("UPDATE bulk_campaigns SET status = 'paused', paused_at = NOW(3) WHERE id = ?", [campaignId], ex);
    const cancelled = await cancelQueuedCampaignCalls(campaignId, ex, "pending", "paused");
    await recalcCampaignCounters(campaignId, ex);
    await campaignLog(campaignId, "warn", "paused", `Campaign paused${cancelled ? ` (${cancelled} queued calls returned to pending)` : ""}`, { queuedCallsCancelled: cancelled }, ex);
    await writeAudit({ actor: user, action: "campaign.paused", entityType: "campaign", entityId: campaignId, metadata: { queuedCallsCancelled: cancelled } }, ex);
  });
  return getCampaignForUser(user.id, campaignId);
}

export async function resumeCampaign(user: SessionUser, campaignId: string): Promise<any> {
  assertVoiceProviderUsable();
  await withTransaction(async (conn) => {
    const ex = exOf(conn);
    const campaign = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? AND user_id = ? FOR UPDATE", [campaignId, user.id], ex);
    if (!campaign) throw new CampaignError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
    if (campaign.status !== "paused") throw new CampaignError(409, "CAMPAIGN_NOT_PAUSED", "Only paused campaigns can be resumed.");
    const scheduledAt = campaign.scheduled_at ? new Date(campaign.scheduled_at) : null;
    const now = new Date();
    const status = scheduledAt && scheduledAt.getTime() > now.getTime() ? "scheduled" : "running";
    await dbExec(
      "UPDATE bulk_campaigns SET status = ?, paused_at = NULL, started_at = CASE WHEN ? = 'running' THEN COALESCE(started_at, NOW(3)) ELSE started_at END WHERE id = ?",
      [status, status, campaignId],
      ex,
    );
    await campaignLog(campaignId, "info", "resumed", status === "running" ? "Campaign resumed" : "Campaign resume deferred until its scheduled time", { status }, ex);
    await writeAudit({ actor: user, action: "campaign.resumed", entityType: "campaign", entityId: campaignId, metadata: { status } }, ex);
    if (status === "running") await enqueueCampaignDispatch(campaignId, 0, ex);
  });
  return getCampaignForUser(user.id, campaignId);
}

export async function cancelCampaign(user: SessionUser, campaignId: string): Promise<any> {
  await withTransaction(async (conn) => {
    const ex = exOf(conn);
    const campaign = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? AND user_id = ? FOR UPDATE", [campaignId, user.id], ex);
    if (!campaign) throw new CampaignError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
    if (["completed", "cancelled"].includes(campaign.status)) throw new CampaignError(409, "CAMPAIGN_ALREADY_ENDED", "This campaign has already ended.");
    const cancelledQueued = await cancelQueuedCampaignCalls(campaignId, ex, "cancelled", "cancelled");
    await dbExec("UPDATE bulk_campaigns SET status = 'cancelled', cancelled_at = NOW(3) WHERE id = ?", [campaignId], ex);
    const cancelledContacts = await dbExec("UPDATE campaign_contacts SET status = 'cancelled', last_error = 'Campaign cancelled' WHERE campaign_id = ? AND status = 'pending'", [campaignId], ex);
    await recalcCampaignCounters(campaignId, ex);
    await campaignLog(campaignId, "warn", "cancelled", "Campaign cancelled by owner", { cancelledQueued, cancelledPending: cancelledContacts.affectedRows }, ex);
    await writeAudit({ actor: user, action: "campaign.cancelled", entityType: "campaign", entityId: campaignId, metadata: { cancelledQueued, cancelledPending: cancelledContacts.affectedRows } }, ex);
  });
  return getCampaignForUser(user.id, campaignId);
}

/* ───────────────────────── Worker: scheduling & dispatch ───────────────────────── */

export async function activateDueCampaigns(limit = 25): Promise<{ activated: number }> {
  const lim = Math.min(100, Math.max(1, limit));
  const rows = await dbQuery<{ id: string }>("SELECT id FROM bulk_campaigns WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= NOW(3) ORDER BY scheduled_at ASC LIMIT ?", [lim]);
  let activated = 0;
  for (const row of rows) {
    const ok = await withTransaction(async (conn) => {
      const ex = exOf(conn);
      const campaign = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? FOR UPDATE", [row.id], ex);
      if (!campaign || campaign.status !== "scheduled" || !campaign.scheduled_at || new Date(campaign.scheduled_at).getTime() > Date.now()) return false;
      await dbExec(
        "UPDATE bulk_campaigns SET status = 'running', started_at = COALESCE(started_at, NOW(3)) WHERE id = ?",
        [campaign.id],
        ex,
      );
      await campaignLog(campaign.id, "info", "scheduled_start", "Scheduled campaign activated", {}, ex);
      await enqueueCampaignDispatch(campaign.id, 0, ex);
      return true;
    });
    if (ok) activated += 1;
  }
  return { activated };
}

/** Scheduler tick also gives running campaigns a nudge so a lost dispatch job cannot stall a campaign. */
export async function nudgeRunningCampaigns(limit = 25): Promise<{ nudged: number }> {
  const lim = Math.min(100, Math.max(1, limit));
  const rows = await dbQuery<{ id: string }>("SELECT id FROM bulk_campaigns WHERE status = 'running' ORDER BY updated_at ASC LIMIT ?", [lim]);
  for (const row of rows) await enqueueCampaignDispatch(row.id, 1000);
  return { nudged: rows.length };
}

async function completeCampaignIfDone(campaignId: string, ex: DbExecutor): Promise<boolean> {
  const campaign = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? FOR UPDATE", [campaignId], ex);
  if (!campaign || campaign.status !== "running") return false;
  const pending = await dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM campaign_contacts WHERE campaign_id = ? AND status IN ('pending','calling')", [campaignId], ex);
  const activeCalls = await dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM voice_call_logs WHERE campaign_id = ? AND status IN ('queued','initiated','ringing')", [campaignId], ex);
  const activeQueued = await dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM queue_jobs WHERE queue = 'voice' AND job_type = 'campaign.call' AND status IN ('pending','processing') AND JSON_UNQUOTE(JSON_EXTRACT(payload, '$.campaignId')) = ?", [campaignId], ex);
  if (Number(pending?.total ?? 0) > 0 || Number(activeCalls?.total ?? 0) > 0 || Number(activeQueued?.total ?? 0) > 0) return false;
  await dbExec("UPDATE bulk_campaigns SET status = 'completed', completed_at = NOW(3) WHERE id = ?", [campaignId], ex);
  await recalcCampaignCounters(campaignId, ex);
  const updated = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ?", [campaignId], ex);
  await campaignLog(campaignId, "info", "completed", `Campaign completed: ${Number(updated?.completed_calls ?? 0)} billable calls, ${Number(updated?.failed_calls ?? 0)} failed`, { completedCalls: Number(updated?.completed_calls ?? 0), failedCalls: Number(updated?.failed_calls ?? 0) }, ex);
  await emitWebhookEvent({
    userId: updated.user_id,
    projectId: updated.project_id,
    eventType: "campaign.completed",
    data: {
      campaignId: updated.id,
      totalContacts: Number(updated.total_contacts),
      processedContacts: Number(updated.processed_contacts),
      completedCalls: Number(updated.completed_calls),
      billableCalls: Number(updated.billable_calls),
      failedCalls: Number(updated.failed_calls),
    },
    executor: ex,
  });
  await createNotification({ userId: updated.user_id, type: "campaign", title: "Bulk calling campaign completed", body: `${updated.name}: ${Number(updated.completed_calls)} completed calls, ${Number(updated.failed_calls)} failed.`, link: `/dashboard/bulk-calling/${updated.id}` }, ex);
  return true;
}

export async function dispatchCampaignJob(payload: { campaignId?: string }): Promise<{ campaignId: string; outcome: string; claimed?: number }> {
  const campaignId = String(payload?.campaignId ?? "");
  if (!campaignId) throw new JobPermanentError("Invalid campaign dispatch payload.");

  type TickResult = { outcome: string; claimed?: number; requeueDelayMs?: number | null };

  let tick: TickResult;
  try {
    tick = await withTransaction(async (conn): Promise<TickResult> => {
      const ex = exOf(conn);
      const campaign = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? FOR UPDATE", [campaignId], ex);
      if (!campaign) return { outcome: "missing", requeueDelayMs: null };
      if (!["running", "scheduled"].includes(campaign.status)) return { outcome: "not_running", requeueDelayMs: null };
      if (campaign.status === "scheduled") {
        if (!campaign.scheduled_at || new Date(campaign.scheduled_at).getTime() > Date.now()) return { outcome: "not_due", requeueDelayMs: null };
        await dbExec("UPDATE bulk_campaigns SET status = 'running', started_at = COALESCE(started_at, NOW(3)) WHERE id = ?", [campaignId], ex);
        campaign.status = "running";
      }

      const now = new Date();
      if (isInQuietHours(campaign.timezone, campaign.quiet_hours_start, campaign.quiet_hours_end, now)) {
        const resumeAt = nextQuietHoursEnd(campaign.timezone, campaign.quiet_hours_start, campaign.quiet_hours_end, now);
        await dbExec("UPDATE bulk_campaigns SET status = 'scheduled', scheduled_at = ? WHERE id = ?", [resumeAt, campaignId], ex);
        await campaignLog(campaignId, "info", "quiet_hours", `Dispatch deferred until quiet hours end (${resumeAt.toISOString()})`, { resumeAt }, ex);
        return { outcome: "quiet_hours", requeueDelayMs: null };
      }

      // Pause/cancel could have arrived while a queued call was waiting for dispatch capacity.
      const pendingCountRow = await dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM campaign_contacts WHERE campaign_id = ? AND status = 'pending'", [campaignId], ex);
      const pendingCount = Number(pendingCountRow?.total ?? 0);
      const activeCallsRow = await dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM voice_call_logs WHERE campaign_id = ? AND status IN ('queued','initiated','ringing')", [campaignId], ex);
      const activeCalls = Number(activeCallsRow?.total ?? 0);
      const callingContactsRow = await dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM campaign_contacts WHERE campaign_id = ? AND status = 'calling'", [campaignId], ex);
      const callingContacts = Number(callingContactsRow?.total ?? 0);

      if (pendingCount === 0 && activeCalls === 0 && callingContacts === 0) {
        const completed = await completeCampaignIfDone(campaignId, ex);
        if (completed) return { outcome: "completed", requeueDelayMs: null };
      }

      // Guard against stale calling contacts with no live call log (e.g. crash after finalize before contact update).
      if (pendingCount === 0 && activeCalls === 0 && callingContacts > 0) {
        await dbExec(
          `UPDATE campaign_contacts cc SET cc.status = 'failed', cc.last_error = 'Call state was lost before completion'
           WHERE cc.campaign_id = ? AND cc.status = 'calling'
             AND NOT EXISTS (SELECT 1 FROM voice_call_logs v WHERE v.campaign_contact_id = cc.id AND v.status IN ('queued','initiated','ringing'))`,
          [campaignId],
          ex,
        );
        await recalcCampaignCounters(campaignId, ex);
        if (await completeCampaignIfDone(campaignId, ex)) return { outcome: "completed", requeueDelayMs: null };
        return { outcome: "monitoring", requeueDelayMs: 5000 };
      }

      const capacity = Math.max(1, Number(campaign.max_concurrent)) - activeCalls;
      if (pendingCount === 0 || capacity <= 0) return { outcome: "monitoring", requeueDelayMs: 5000 };

      const contacts = await dbQuery<any>(
        "SELECT * FROM campaign_contacts WHERE campaign_id = ? AND status = 'pending' ORDER BY created_at ASC, id ASC LIMIT ? FOR UPDATE SKIP LOCKED",
        [campaignId, Math.min(capacity, 25)],
        ex,
      );
      if (contacts.length === 0) return { outcome: "monitoring", requeueDelayMs: 5000 };

      // Verify the provider is usable before reserving credits for this tick.
      let provider: "mock" | "agni";
      try {
        const mode = voiceTransportMode();
        if (mode === "agni") {
          await dbExec("UPDATE bulk_campaigns SET status = 'paused', paused_at = NOW(3) WHERE id = ?", [campaignId], ex);
          await campaignLog(campaignId, "error", "provider_blocked", "Live calling is blocked pending official provider integration", {}, ex);
          return { outcome: "provider_blocked", requeueDelayMs: null };
        }
        provider = mode;
      } catch (error) {
        await dbExec("UPDATE bulk_campaigns SET status = 'paused', paused_at = NOW(3) WHERE id = ?", [campaignId], ex);
        await campaignLog(campaignId, "error", "provider_unavailable", error instanceof Error ? error.message : "Voice provider unavailable", {}, ex);
        return { outcome: "provider_unavailable", requeueDelayMs: null };
      }

      let claimed = 0;
      for (const contact of contacts) {
        const suppressed = await dbOne<{ id: string }>("SELECT id FROM suppression_list WHERE user_id = ? AND phone = ? LIMIT 1", [campaign.user_id, contact.phone], ex);
        if (suppressed) {
          await dbExec("UPDATE campaign_contacts SET status = 'suppressed', last_error = 'Suppressed contact' WHERE id = ?", [contact.id], ex);
          await campaignLog(campaignId, "info", "contact_suppressed", "Skipped a suppressed contact", { contactId: contact.id }, ex);
          continue;
        }
        const callLogId = newId();
        const masked = maskPhone(contact.phone);
        await dbExec(
          `INSERT INTO voice_call_logs (id, user_id, project_id, campaign_id, campaign_contact_id, call_type, recipient_masked, provider, status)
           VALUES (?, ?, ?, ?, ?, 'bulk_campaign', ?, ?, 'queued')`,
          [callLogId, campaign.user_id, campaign.project_id, campaignId, contact.id, masked, provider],
          ex,
        );
        await reserveCredits(
          {
            userId: campaign.user_id,
            serviceId: "bulk_calling",
            amount: 1,
            referenceType: "campaign_call",
            referenceId: callLogId,
            description: `Reserved 1 credit for bulk calling campaign ${campaign.name}`,
            idempotencyKey: `campaign_reserve:${callLogId}`,
          },
          ex,
        );
        await dbExec("UPDATE campaign_contacts SET status = 'calling', attempts = attempts + 1, last_error = NULL WHERE id = ?", [contact.id], ex);
        await enqueueJob({
          queue: "voice",
          jobType: "campaign.call",
          payload: { campaignId, contactId: contact.id, callLogId },
          priority: 4,
          maxAttempts: 2,
          idempotencyKey: `campaign_call:${callLogId}`,
          executor: ex,
        });
        claimed += 1;
      }
      await recalcCampaignCounters(campaignId, ex);
      return { outcome: "dispatched", claimed, requeueDelayMs: 5000 };
    });
  } catch (error) {
    if (error instanceof CampaignError) throw error;
    // Insufficient credits (or expired subscription) pauses the campaign without losing contacts.
    const message = error instanceof Error ? error.message : "Unable to reserve calling credits.";
    const code = (error as any)?.code && typeof (error as any).code === "string" ? String((error as any).code) : "CREDITS_UNAVAILABLE";
    const paused = await withTransaction(async (conn) => {
      const ex = exOf(conn);
      const campaign = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? FOR UPDATE", [campaignId], ex);
      if (!campaign) return false;
      if (campaign.status !== "running") return false;
      await dbExec("UPDATE bulk_campaigns SET status = 'paused', paused_at = NOW(3) WHERE id = ?", [campaignId], ex);
      await campaignLog(campaignId, "error", "credit_pause", `Campaign paused: ${message}`, { code }, ex);
      await createNotification({ userId: campaign.user_id, type: "campaign", title: "Campaign paused — credits required", body: `${campaign.name} was paused because credits could not be reserved: ${message}`, link: `/dashboard/bulk-calling/${campaign.id}` }, ex);
      return true;
    });
    if (paused) return { campaignId, outcome: "paused_insufficient_credits" };
    throw error;
  }

  if (tick.requeueDelayMs !== null && tick.requeueDelayMs !== undefined) {
    await enqueueCampaignDispatch(campaignId, tick.requeueDelayMs);
  }
  return { campaignId, outcome: tick.outcome, claimed: tick.claimed ?? 0 };
}

/* ───────────────────────── Worker: campaign call & reconciliation ───────────────────────── */

interface CallFailureInfo {
  provider: string;
  status: VoiceCallStatus | string;
  errorCode: string;
  errorMessage: string;
  providerCallId?: string | null;
  durationSeconds?: number;
  rawStatus?: string | null;
}

async function finalizeCampaignCallSuccess(callLogId: string, info: { providerCallId: string | null; durationSeconds: number; rawStatus?: string | null }): Promise<{ outcome: string; campaignId?: string }> {
  const result = await withTransaction(async (conn) => {
    const ex = exOf(conn);
    const log = await dbOne<any>("SELECT * FROM voice_call_logs WHERE id = ? FOR UPDATE", [callLogId], ex);
    if (!log) return { outcome: "missing" as const };
    if (log.billed_at) return { outcome: "already_billed" as const, campaignId: log.campaign_id };
    if (!["queued", "initiated", "ringing", "completed"].includes(log.status) && !["completed"].includes(log.status)) {
      // A call cancelled before completion is not billed even if a late status arrives.
      return { outcome: "cancelled", campaignId: log.campaign_id };
    }
    if (!log.campaign_id) return { outcome: "no_campaign" as const };
    const campaign = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? FOR UPDATE", [log.campaign_id], ex);
    if (!campaign) return { outcome: "campaign_missing" as const };

    await settleReservedCredits(
      {
        userId: log.user_id,
        serviceId: "bulk_calling",
        reservedAmount: 1,
        actualCredits: 1,
        quantity: 1,
        unit: "call",
        referenceType: "campaign_call",
        referenceId: log.id,
        providerCost: null,
        providerCurrency: "BDT",
        description: `Completed billable call for campaign ${campaign.name}`,
        idempotencyKey: `campaign_settle:${log.id}`,
      },
      ex,
    );

    const duration = Math.max(0, Math.round(info.durationSeconds || 0));
    await dbExec(
      `UPDATE voice_call_logs
       SET status = 'completed', provider_call_id = COALESCE(?, provider_call_id), duration_seconds = ?, billable = 1,
           provider_payload = CAST(? AS JSON), initiated_at = COALESCE(initiated_at, NOW(3)), answered_at = NOW(3), ended_at = NOW(3), billed_at = NOW(3),
           error_code = NULL, error_message = NULL
       WHERE id = ?`,
      [info.providerCallId, duration, JSON.stringify({ status: info.rawStatus ?? "completed" }), log.id],
      ex,
    );
    if (log.campaign_contact_id) {
      await dbExec("UPDATE campaign_contacts SET status = 'completed', last_error = NULL WHERE id = ?", [log.campaign_contact_id], ex);
    }
    await recalcCampaignCounters(campaign.id, ex);
    await emitWebhookEvent({
      userId: log.user_id,
      projectId: campaign.project_id,
      eventType: "call.completed",
      data: {
        callId: log.id,
        campaignId: campaign.id,
        campaignContactId: log.campaign_contact_id,
        callType: "bulk_campaign",
        durationSeconds: duration,
        billable: true,
      },
      executor: ex,
    });
    await campaignLog(campaign.id, "info", "call_completed", "Campaign call completed and billed", { callLogId: log.id, contactId: log.campaign_contact_id, durationSeconds: duration }, ex);
    if (campaign.status === "running") await completeCampaignIfDone(campaign.id, ex);
    return { outcome: "completed" as const, campaignId: campaign.id as string };
  });
  if (result.outcome === "completed" && result.campaignId) await enqueueCampaignDispatch(result.campaignId, 0);
  return result;
}

async function finalizeCampaignCallFailure(callLogId: string, info: CallFailureInfo, opts: { rawStatus?: string | null } = {}): Promise<{ outcome: string; campaignId?: string; willRetry?: boolean }> {
  const result = await withTransaction(async (conn) => {
    const ex = exOf(conn);
    const log = await dbOne<any>("SELECT * FROM voice_call_logs WHERE id = ? FOR UPDATE", [callLogId], ex);
    if (!log) return { outcome: "missing" as const };
    if (log.billed_at) return { outcome: "already_billed" as const, campaignId: log.campaign_id };
    if (!["queued", "initiated", "ringing"].includes(log.status)) return { outcome: "already_final", campaignId: log.campaign_id };
    if (!log.campaign_id) {
      await releaseReservedCredits({ userId: log.user_id, serviceId: "bulk_calling", amount: 1, referenceType: "campaign_call", referenceId: log.id, description: "Released failed campaign call reservation" }, ex);
      await dbExec("UPDATE voice_call_logs SET status = 'failed', billable = 0, error_code = ?, error_message = ?, ended_at = NOW(3) WHERE id = ?", [info.errorCode.slice(0, 80), info.errorMessage.slice(0, 500), log.id], ex);
      return { outcome: "failed_no_campaign" as const };
    }
    const campaign = await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? FOR UPDATE", [log.campaign_id], ex);
    if (!campaign) return { outcome: "campaign_missing" as const };

    await releaseReservedCredits(
      {
        userId: log.user_id,
        serviceId: "bulk_calling",
        amount: 1,
        referenceType: "campaign_call",
        referenceId: log.id,
        description: `Released reservation for failed campaign call (${info.errorCode})`,
      },
      ex,
    );

    const status = String(info.status || "failed");
    const duration = Math.max(0, Math.round(info.durationSeconds || 0));
    await dbExec(
      `UPDATE voice_call_logs
       SET status = ?, provider_call_id = COALESCE(?, provider_call_id), duration_seconds = ?, billable = 0,
           error_code = ?, error_message = ?, provider_payload = CAST(? AS JSON),
           initiated_at = COALESCE(initiated_at, NOW(3)), ended_at = NOW(3)
       WHERE id = ?`,
      [status.slice(0, 20), info.providerCallId ?? null, duration, info.errorCode.slice(0, 80), info.errorMessage.slice(0, 500), JSON.stringify({ status: opts.rawStatus ?? info.rawStatus ?? status }), log.id],
      ex,
    );

    const contact = log.campaign_contact_id ? await dbOne<any>("SELECT * FROM campaign_contacts WHERE id = ? FOR UPDATE", [log.campaign_contact_id], ex) : null;
    let willRetry = false;
    if (contact) {
      const retryable = ["failed", "no_answer", "busy"].includes(status);
      const attempts = Number(contact.attempts);
      const maxAttempts = Number(campaign.max_retries) + 1;
      if (campaign.status === "cancelled") {
        await dbExec("UPDATE campaign_contacts SET status = 'cancelled', last_error = ? WHERE id = ?", ["Campaign cancelled", contact.id], ex);
      } else if (retryable && attempts < maxAttempts) {
        willRetry = true;
        await dbExec("UPDATE campaign_contacts SET status = 'pending', last_error = ? WHERE id = ?", [`Attempt ${attempts}/${maxAttempts} failed: ${info.errorCode}`.slice(0, 500), contact.id], ex);
      } else {
        await dbExec("UPDATE campaign_contacts SET status = 'failed', last_error = ? WHERE id = ?", [`${info.errorCode}: ${info.errorMessage}`.slice(0, 500), contact.id], ex);
      }
    }
    await recalcCampaignCounters(campaign.id, ex);
    await emitWebhookEvent({
      userId: log.user_id,
      projectId: campaign.project_id,
      eventType: "call.failed",
      data: {
        callId: log.id,
        campaignId: campaign.id,
        campaignContactId: log.campaign_contact_id,
        callType: "bulk_campaign",
        status,
        errorCode: info.errorCode,
        attempt: contact ? Number(contact.attempts) : null,
        willRetry,
        billable: false,
      },
      executor: ex,
    });
    await campaignLog(campaign.id, willRetry ? "warn" : "error", willRetry ? "call_retry" : "call_failed", `Campaign call ${status}: ${info.errorCode}${willRetry ? " (will retry)" : ""}`, { callLogId: log.id, contactId: log.campaign_contact_id, status, errorCode: info.errorCode, willRetry }, ex);
    if (campaign.status === "running") await completeCampaignIfDone(campaign.id, ex);
    return { outcome: willRetry ? "retry_scheduled" : "failed" as const, campaignId: campaign.id as string, willRetry };
  });
  if (result.campaignId && (result.outcome === "failed" || result.outcome === "retry_scheduled")) await enqueueCampaignDispatch(result.campaignId, 0);
  return result;
}

export async function processCampaignCallJob(payload: { campaignId?: string; contactId?: string; callLogId?: string }): Promise<{ callLogId: string; outcome: string }> {
  const callLogId = String(payload?.callLogId ?? "");
  if (!callLogId) throw new JobPermanentError("Invalid campaign call payload.");
  const log = await dbOne<any>("SELECT * FROM voice_call_logs WHERE id = ? LIMIT 1", [callLogId]);
  if (!log) return { callLogId, outcome: "missing" };
  if (log.billed_at || log.status !== "queued") return { callLogId, outcome: "skipped" };

  const campaign = log.campaign_id ? await dbOne<any>("SELECT * FROM bulk_campaigns WHERE id = ? LIMIT 1", [log.campaign_id]) : null;
  const contact = log.campaign_contact_id ? await dbOne<any>("SELECT * FROM campaign_contacts WHERE id = ? LIMIT 1", [log.campaign_contact_id]) : null;
  if (!campaign || !contact) {
    await finalizeCampaignCallFailure(callLogId, { provider: "unknown", status: "failed", errorCode: "CALL_STATE_MISSING", errorMessage: "Campaign or contact record no longer exists." });
    return { callLogId, outcome: "failed" };
  }
  if (campaign.status !== "running") {
    // The call was queued but the campaign was paused/cancelled/deferred before it could start.
    await withTransaction(async (conn) => {
      const ex = exOf(conn);
      const fresh = await dbOne<any>("SELECT * FROM voice_call_logs WHERE id = ? FOR UPDATE", [callLogId], ex);
      if (!fresh || fresh.status !== "queued") return;
      await releaseReservedCredits({ userId: fresh.user_id, serviceId: "bulk_calling", amount: 1, referenceType: "campaign_call", referenceId: fresh.id, description: "Released reservation for deferred campaign call" }, ex);
      await dbExec("UPDATE voice_call_logs SET status = 'cancelled', error_code = 'CAMPAIGN_NOT_RUNNING', error_message = ?, ended_at = NOW(3) WHERE id = ?", [`Campaign is ${campaign.status}`, fresh.id], ex);
      if (fresh.campaign_contact_id) {
        await dbExec("UPDATE campaign_contacts SET status = ?, attempts = GREATEST(attempts - 1, 0) WHERE id = ? AND status = 'calling'", [campaign.status === "cancelled" ? "cancelled" : "pending", fresh.campaign_contact_id], ex);
      }
      await recalcCampaignCounters(campaign.id, ex);
    });
    return { callLogId, outcome: "deferred" };
  }
  if (!campaign.asset_id) {
    await finalizeCampaignCallFailure(callLogId, { provider: "voice", status: "failed", errorCode: "ASSET_MISSING", errorMessage: "Campaign audio asset is missing." });
    return { callLogId, outcome: "failed" };
  }

  try {
    const result = await initiateVoiceCall({
      to: contact.phone,
      callType: "bulk_campaign",
      audioAssetId: campaign.asset_id,
      audioUrl: null,
      referenceId: callLogId,
    });
    if (result.status === "completed" && result.billable) {
      const final = await finalizeCampaignCallSuccess(callLogId, { providerCallId: result.providerCallId, durationSeconds: result.durationSeconds, rawStatus: result.rawStatus ?? null });
      return { callLogId, outcome: final.outcome };
    }
    if (result.status === "initiated" || result.status === "ringing") {
      await withTransaction(async (conn) => {
        const ex = exOf(conn);
        const fresh = await dbOne<any>("SELECT * FROM voice_call_logs WHERE id = ? FOR UPDATE", [callLogId], ex);
        if (!fresh || fresh.status !== "queued") return;
        await dbExec(
          "UPDATE voice_call_logs SET status = ?, provider_call_id = ?, provider_payload = CAST(? AS JSON), initiated_at = NOW(3) WHERE id = ?",
          [result.status, result.providerCallId, JSON.stringify({ status: result.rawStatus ?? result.status }), callLogId],
          ex,
        );
        await enqueueJob({
          queue: "reconcile",
          jobType: "campaign.reconcile_call",
          payload: { callLogId, attempt: 0 },
          priority: 4,
          maxAttempts: 3,
          idempotencyKey: `campaign_reconcile:${callLogId}:0`,
          availableAt: new Date(Date.now() + 60_000),
          executor: ex,
        });
      });
      return { callLogId, outcome: "initiated" };
    }
    const errorCode = result.status === "completed" ? "CALL_NOT_BILLABLE" : `CALL_${String(result.status).toUpperCase()}`;
    const final = await finalizeCampaignCallFailure(callLogId, {
      provider: result.provider,
      status: result.status,
      errorCode,
      errorMessage: result.errorMessage || `Voice call did not complete (${result.status}).`,
      providerCallId: result.providerCallId,
      durationSeconds: result.durationSeconds,
      rawStatus: result.rawStatus ?? null,
    });
    return { callLogId, outcome: final.outcome };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Voice call could not be initiated.";
    const final = await finalizeCampaignCallFailure(callLogId, {
      provider: "voice",
      status: "failed",
      errorCode: error instanceof ConfigurationError ? "CONFIGURATION_REQUIRED" : "PROVIDER_SEND_FAILED",
      errorMessage: message,
    });
    if (error instanceof ConfigurationError) return { callLogId, outcome: final.outcome };
    return { callLogId, outcome: final.outcome };
  }
}

export async function reconcileCampaignCallJob(payload: { callLogId?: string; attempt?: number }): Promise<{ callLogId: string; outcome: string }> {
  const callLogId = String(payload?.callLogId ?? "");
  const attempt = Math.max(0, Math.floor(Number(payload?.attempt ?? 0)));
  if (!callLogId) throw new JobPermanentError("Invalid campaign reconciliation payload.");
  const log = await dbOne<any>("SELECT * FROM voice_call_logs WHERE id = ? LIMIT 1", [callLogId]);
  if (!log) return { callLogId, outcome: "missing" };
  if (log.billed_at || !["initiated", "ringing"].includes(log.status) || !log.provider_call_id) return { callLogId, outcome: "closed" };

  let status: { status: VoiceCallStatus; durationSeconds: number; billable: boolean };
  try {
    status = await fetchVoiceCallStatus(log.provider, log.provider_call_id);
  } catch (error) {
    if (error instanceof ConfigurationError) {
      const final = await finalizeCampaignCallFailure(callLogId, { provider: log.provider, status: "failed", errorCode: "RECONCILIATION_UNAVAILABLE", errorMessage: error.message, providerCallId: log.provider_call_id });
      return { callLogId, outcome: final.outcome };
    }
    throw error;
  }

  if (status.status === "completed" && status.billable) {
    const final = await finalizeCampaignCallSuccess(callLogId, { providerCallId: log.provider_call_id, durationSeconds: status.durationSeconds, rawStatus: "completed" });
    return { callLogId, outcome: final.outcome };
  }
  if (["completed", "failed", "no_answer", "busy", "rejected", "cancelled"].includes(status.status)) {
    const errorCode = status.status === "completed" ? "CALL_NOT_BILLABLE" : `CALL_${status.status.toUpperCase()}`;
    const final = await finalizeCampaignCallFailure(callLogId, {
      provider: log.provider,
      status: status.status,
      errorCode,
      errorMessage: `Voice call ended with status: ${status.status}`,
      providerCallId: log.provider_call_id,
      durationSeconds: status.durationSeconds,
    });
    return { callLogId, outcome: final.outcome };
  }
  if (attempt >= 29) {
    const final = await finalizeCampaignCallFailure(callLogId, { provider: log.provider, status: "failed", errorCode: "CALL_STATUS_TIMEOUT", errorMessage: "Call status could not be confirmed in time.", providerCallId: log.provider_call_id });
    return { callLogId, outcome: final.outcome };
  }
  await enqueueJob({
    queue: "reconcile",
    jobType: "campaign.reconcile_call",
    payload: { callLogId, attempt: attempt + 1 },
    priority: 4,
    maxAttempts: 3,
    idempotencyKey: `campaign_reconcile:${callLogId}:${attempt + 1}`,
    availableAt: new Date(Date.now() + 60_000),
  });
  return { callLogId, outcome: "pending" };
}

/** Lightweight worker maintenance hook for campaign state. */
export async function campaignWorkerTick(): Promise<{ activated: number; nudged: number }> {
  const active = await activateDueCampaigns(25);
  const nudge = await nudgeRunningCampaigns(25);
  return { activated: active.activated, nudged: nudge.nudged };
}
