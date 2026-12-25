import { resolveTxt } from "node:dns/promises";
import { dbExec, dbOne, dbQuery, isDuplicateKeyError, parseJsonColumn } from "./db";
import { generateApiKey, generateToken, newId, sha256Hex } from "./crypto";
import { assertPermission, type SessionUser } from "./auth";
import { writeAudit } from "./audit";
import { assertPublicHttpUrl, domainMatches, normalizeDomain, sanitizeText } from "./phone";

export class ProjectError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ProjectError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const API_KEY_SCOPES = ["otp.send", "otp.verify", "otp.read", "chatbot.chat", "campaigns.manage"] as const;
export const API_KEY_SCOPE_OPTIONS = API_KEY_SCOPES;

function serializeProject(row: any) {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    domainCount: row.domain_count !== undefined ? Number(row.domain_count) : undefined,
    verifiedDomainCount: row.verified_domain_count !== undefined ? Number(row.verified_domain_count) : undefined,
    activeKeyCount: row.active_key_count !== undefined ? Number(row.active_key_count) : undefined,
    campaignCount: row.campaign_count !== undefined ? Number(row.campaign_count) : undefined,
    chatbotCount: row.chatbot_count !== undefined ? Number(row.chatbot_count) : undefined,
  };
}

function serializeDomain(row: any) {
  return {
    id: row.id,
    projectId: row.project_id,
    domain: row.domain,
    status: row.status,
    verifiedAt: row.verified_at ?? null,
    createdAt: row.created_at,
    verification: row.verified_at
      ? null
      : {
          token: row.verification_token,
          dnsTxt: { host: `_ava-verification.${row.domain}`, type: "TXT", value: row.verification_token },
          httpFile: { url: `https://${row.domain}/.well-known/ava-verification.txt`, content: row.verification_token },
          note: "Publish either the DNS TXT record or the HTTPS text file, then run verification.",
        },
  };
}

function serializeApiKey(row: any) {
  return {
    id: row.id,
    projectId: row.project_id ?? null,
    name: row.name,
    kind: row.kind,
    prefix: row.prefix,
    lastFour: row.last_four,
    maskedKey: `${row.prefix}${"*".repeat(12)}${row.last_four}`,
    scopes: parseJsonColumn<string[]>(row.scopes, []),
    status: row.status,
    lastUsedAt: row.last_used_at ?? null,
    expiresAt: row.expires_at ?? null,
    revokedAt: row.revoked_at ?? null,
    createdAt: row.created_at,
  };
}

async function maxLimitForUser(userId: string, column: "max_projects" | "api_limit"): Promise<number | null> {
  const row = await dbOne<{ limit_value: number | null }>(
    `SELECT MAX(d.${column}) AS limit_value
     FROM subscriptions s JOIN package_durations d ON d.id = s.package_duration_id
     WHERE s.user_id = ? AND s.status = 'active' AND s.expires_at > NOW(3) AND d.${column} IS NOT NULL`,
    [userId],
  );
  const value = row?.limit_value;
  return value === null || value === undefined ? null : Number(value);
}

async function getOwnedProject(userId: string, projectId: string): Promise<any> {
  const row = await dbOne<any>("SELECT * FROM projects WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1", [projectId, userId]);
  if (!row) throw new ProjectError(404, "PROJECT_NOT_FOUND", "Project not found.");
  return row;
}

/* ───────────────────────── Projects ───────────────────────── */

export async function listProjects(userId: string): Promise<any[]> {
  const rows = await dbQuery<any>(
    `SELECT p.*,
            (SELECT COUNT(*) FROM project_domains d WHERE d.project_id = p.id) AS domain_count,
            (SELECT COUNT(*) FROM project_domains d WHERE d.project_id = p.id AND d.status = 'verified') AS verified_domain_count,
            (SELECT COUNT(*) FROM api_keys k WHERE k.project_id = p.id AND k.status = 'active' AND k.revoked_at IS NULL) AS active_key_count,
            (SELECT COUNT(*) FROM bulk_campaigns c WHERE c.project_id = p.id) AS campaign_count,
            (SELECT COUNT(*) FROM chatbot_projects cb WHERE cb.project_id = p.id) AS chatbot_count
     FROM projects p WHERE p.user_id = ? AND p.deleted_at IS NULL ORDER BY p.created_at DESC LIMIT 200`,
    [userId],
  );
  return rows.map(serializeProject);
}

export async function getProjectForUser(userId: string, projectId: string): Promise<any> {
  const project = await getOwnedProject(userId, projectId);
  const [domains, keys] = await Promise.all([
    dbQuery<any>("SELECT * FROM project_domains WHERE project_id = ? ORDER BY created_at ASC", [projectId]),
    dbQuery<any>(
      `SELECT id, project_id, name, kind, prefix, last_four, scopes, status, last_used_at, expires_at, revoked_at, created_at
       FROM api_keys WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 100`,
      [projectId, userId],
    ),
  ]);
  return { project: serializeProject(project), domains: domains.map(serializeDomain), apiKeys: keys.map(serializeApiKey) };
}

export async function createProject(user: SessionUser, input: { name: string; description?: string | null }): Promise<any> {
  assertPermission(user, "projects.manage");
  const name = sanitizeText(String(input.name ?? ""), 120);
  if (name.length < 2) throw new ProjectError(400, "INVALID_NAME", "Project name must be at least 2 characters long.");
  const description = input.description ? sanitizeText(String(input.description), 500) || null : null;
  const maxProjects = await maxLimitForUser(user.id, "max_projects");
  const countRow = await dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM projects WHERE user_id = ? AND deleted_at IS NULL", [user.id]);
  const current = Number(countRow?.total ?? 0);
  if (maxProjects !== null && current >= maxProjects) {
    throw new ProjectError(409, "PROJECT_LIMIT_REACHED", `Your active package allows at most ${maxProjects} project(s). Upgrade or renew to add more.`);
  }
  if (current >= 500) throw new ProjectError(409, "PROJECT_LIMIT_REACHED", "Project limit reached.");
  const id = newId();
  await dbExec(
    "INSERT INTO projects (id, user_id, name, description, status) VALUES (?, ?, ?, ?, 'active')",
    [id, user.id, name, description],
  );
  await writeAudit({ actor: user, action: "project.created", entityType: "project", entityId: id });
  const project = await getProjectForUser(user.id, id);
  return project.project;
}

export async function updateProject(
  user: SessionUser,
  projectId: string,
  patch: { name?: string; description?: string | null; status?: "active" | "archived" },
): Promise<any> {
  assertPermission(user, "projects.manage");
  await getOwnedProject(user.id, projectId);
  const fields: string[] = [];
  const params: unknown[] = [];
  if (patch.name !== undefined) {
    const name = sanitizeText(patch.name, 120);
    if (name.length < 2) throw new ProjectError(400, "INVALID_NAME", "Project name must be at least 2 characters long.");
    fields.push("name = ?");
    params.push(name);
  }
  if (patch.description !== undefined) {
    fields.push("description = ?");
    params.push(patch.description ? sanitizeText(patch.description, 500) || null : null);
  }
  if (patch.status !== undefined) {
    if (patch.status !== "active" && patch.status !== "archived") throw new ProjectError(400, "INVALID_STATUS", "Status must be active or archived.");
    fields.push("status = ?");
    params.push(patch.status);
  }
  if (fields.length > 0) {
    params.push(projectId, user.id);
    await dbExec(`UPDATE projects SET ${fields.join(", ")} WHERE id = ? AND user_id = ?`, params);
    await writeAudit({ actor: user, action: "project.updated", entityType: "project", entityId: projectId, metadata: { fields: Object.keys(patch) } });
  }
  return (await getProjectForUser(user.id, projectId)).project;
}

export async function deleteProject(user: SessionUser, projectId: string): Promise<void> {
  assertPermission(user, "projects.manage");
  await getOwnedProject(user.id, projectId);
  await dbExec("UPDATE projects SET deleted_at = NOW(3), status = 'archived' WHERE id = ? AND user_id = ?", [projectId, user.id]);
  await dbExec("UPDATE api_keys SET status = 'revoked', revoked_at = NOW(3) WHERE project_id = ? AND user_id = ? AND revoked_at IS NULL", [projectId, user.id]);
  await writeAudit({ actor: user, action: "project.deleted", entityType: "project", entityId: projectId });
}

/* ───────────────────────── Project domains ───────────────────────── */

export async function addProjectDomain(user: SessionUser, projectId: string, rawDomain: string): Promise<any> {
  assertPermission(user, "projects.manage");
  await getOwnedProject(user.id, projectId);
  const domain = normalizeDomain(String(rawDomain ?? ""));
  if (!domain) throw new ProjectError(400, "INVALID_DOMAIN", "Enter a valid public domain such as example.com.");
  const countRow = await dbOne<{ total: number }>("SELECT COUNT(*) AS total FROM project_domains WHERE project_id = ?", [projectId]);
  if (Number(countRow?.total ?? 0) >= 20) throw new ProjectError(409, "DOMAIN_LIMIT_REACHED", "A project can register at most 20 domains.");
  const id = newId();
  const token = `ava-verify-${generateToken(18)}`;
  try {
    await dbExec(
      "INSERT INTO project_domains (id, project_id, domain, verification_token, status) VALUES (?, ?, ?, ?, 'pending')",
      [id, projectId, domain, token],
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new ProjectError(409, "DOMAIN_ALREADY_ADDED", "This domain is already registered to the project.");
    throw error;
  }
  await writeAudit({ actor: user, action: "project.domain_added", entityType: "project_domain", entityId: id, metadata: { projectId, domain } });
  const row = await dbOne<any>("SELECT * FROM project_domains WHERE id = ? LIMIT 1", [id]);
  return serializeDomain(row);
}

export async function verifyProjectDomain(user: SessionUser, projectId: string, domainId: string): Promise<{ verified: boolean; domain: string; checks: { dnsTxt: boolean; httpFile: boolean }; message: string }> {
  assertPermission(user, "projects.manage");
  await getOwnedProject(user.id, projectId);
  const row = await dbOne<any>("SELECT * FROM project_domains WHERE id = ? AND project_id = ? LIMIT 1", [domainId, projectId]);
  if (!row) throw new ProjectError(404, "DOMAIN_NOT_FOUND", "Project domain not found.");
  if (row.status === "verified") return { verified: true, domain: row.domain, checks: { dnsTxt: true, httpFile: false }, message: "Domain is already verified." };

  let dnsOk = false;
  let httpOk = false;
  const errors: string[] = [];
  try {
    const records = await resolveTxt(`_ava-verification.${row.domain}`);
    dnsOk = records.some((chunks) => chunks.join("").trim() === row.verification_token);
    if (!dnsOk) errors.push("TXT record was found but does not contain this project's verification token.");
  } catch (error) {
    errors.push(`DNS TXT lookup failed: ${error instanceof Error ? error.message : "not found"}`);
  }
  if (!dnsOk) {
    try {
      const url = await assertPublicHttpUrl(`https://${row.domain}/.well-known/ava-verification.txt`, { allowHttp: false });
      const response = await fetch(url.toString(), {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers: { Accept: "text/plain" },
      });
      if (response.status >= 300 && response.status < 400) {
        errors.push("Verification file request was redirected; serve the file directly over HTTPS.");
      } else if (!response.ok) {
        errors.push(`Verification file returned HTTP ${response.status}.`);
      } else {
        const text = (await response.text()).slice(0, 2000).trim();
        httpOk = text === row.verification_token;
        if (!httpOk) errors.push("Verification file content does not match the token.");
      }
    } catch (error) {
      errors.push(`Verification file check failed: ${error instanceof Error ? error.message : "not reachable"}`);
    }
  }
  if (dnsOk || httpOk) {
    await dbExec("UPDATE project_domains SET status = 'verified', verified_at = NOW(3) WHERE id = ? AND project_id = ?", [domainId, projectId]);
    await writeAudit({ actor: user, action: "project.domain_verified", entityType: "project_domain", entityId: domainId, metadata: { domain: row.domain, method: dnsOk ? "dns_txt" : "http_file" } });
    return { verified: true, domain: row.domain, checks: { dnsTxt: dnsOk, httpFile: httpOk }, message: "Domain verified successfully." };
  }
  await writeAudit({ actor: user, action: "project.domain_verification_failed", entityType: "project_domain", entityId: domainId, metadata: { domain: row.domain } });
  throw new ProjectError(422, "DOMAIN_VERIFICATION_FAILED", "Domain verification failed. Publish the provided TXT record or HTTPS verification file and try again.", {
    checks: { dnsTxt: dnsOk, httpFile: httpOk },
    errors: errors.slice(0, 4),
  });
}

export async function deleteProjectDomain(user: SessionUser, projectId: string, domainId: string): Promise<void> {
  assertPermission(user, "projects.manage");
  await getOwnedProject(user.id, projectId);
  const result = await dbExec("DELETE FROM project_domains WHERE id = ? AND project_id = ?", [domainId, projectId]);
  if (result.affectedRows === 0) throw new ProjectError(404, "DOMAIN_NOT_FOUND", "Project domain not found.");
  await writeAudit({ actor: user, action: "project.domain_removed", entityType: "project_domain", entityId: domainId, metadata: { projectId } });
}

/** Used by OTP flows that are bound to a registered domain (reserved for future client checks). */
export async function projectHasVerifiedDomain(projectId: string, host: string): Promise<boolean> {
  const rows = await dbQuery<{ domain: string }>("SELECT domain FROM project_domains WHERE project_id = ? AND status = 'verified'", [projectId]);
  return rows.some((r) => domainMatches(host, r.domain));
}

/* ───────────────────────── API keys ───────────────────────── */

export async function listApiKeys(userId: string, projectId?: string | null): Promise<any[]> {
  const params: unknown[] = [userId];
  let sql = `SELECT id, project_id, name, kind, prefix, last_four, scopes, status, last_used_at, expires_at, revoked_at, created_at
             FROM api_keys WHERE user_id = ?`;
  if (projectId) {
    sql += " AND project_id = ?";
    params.push(projectId);
  }
  sql += " ORDER BY created_at DESC LIMIT 200";
  const rows = await dbQuery<any>(sql, params);
  return rows.map(serializeApiKey);
}

function sanitizeScopes(scopes: unknown, defaultScopes: string[]): string[] {
  if (scopes === undefined || scopes === null) return defaultScopes;
  if (!Array.isArray(scopes)) throw new ProjectError(400, "INVALID_SCOPES", "Scopes must be an array.");
  const allowed = new Set<string>(API_KEY_SCOPES);
  const out: string[] = [];
  for (const item of scopes) {
    const scope = String(item).trim();
    if (!allowed.has(scope)) throw new ProjectError(400, "INVALID_SCOPES", `Unknown scope: ${scope}`);
    if (!out.includes(scope)) out.push(scope);
  }
  return out;
}

export async function createApiKey(
  user: SessionUser,
  input: { name: string; projectId?: string | null; kind?: "secret" | "public"; scopes?: string[]; expiresAt?: string | null },
): Promise<{ apiKey: any; key: string }> {
  assertPermission(user, "apikeys.manage");
  const name = sanitizeText(String(input.name ?? ""), 120);
  if (name.length < 2) throw new ProjectError(400, "INVALID_NAME", "Key name must be at least 2 characters long.");
  const kind = input.kind === "public" ? "public" : "secret";
  let projectId: string | null = null;
  if (input.projectId) {
    const project = await getOwnedProject(user.id, input.projectId);
    projectId = project.id;
  }
  const scopes = sanitizeScopes(input.scopes, kind === "secret" ? ["otp.send", "otp.verify", "otp.read", "chatbot.chat"] : []);

  let expiresAt: Date | null = null;
  if (input.expiresAt) {
    const parsed = new Date(input.expiresAt);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) throw new ProjectError(400, "INVALID_EXPIRY", "Expiry must be a future date.");
    expiresAt = parsed;
  }

  const maxKeys = await maxLimitForUser(user.id, "api_limit");
  const countRow = await dbOne<{ total: number }>(
    "SELECT COUNT(*) AS total FROM api_keys WHERE user_id = ? AND status = 'active' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW(3))",
    [user.id],
  );
  const current = Number(countRow?.total ?? 0);
  if (maxKeys !== null && current >= maxKeys) {
    throw new ProjectError(409, "API_KEY_LIMIT_REACHED", `Your active package allows at most ${maxKeys} active API key(s). Upgrade or renew to create more.`);
  }
  if (current >= 100) throw new ProjectError(409, "API_KEY_LIMIT_REACHED", "Active API key limit reached.");

  const generated = generateApiKey(kind);
  const id = newId();
  await dbExec(
    `INSERT INTO api_keys (id, user_id, project_id, name, kind, prefix, last_four, key_hash, scopes, status, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), 'active', ?)`,
    [id, user.id, projectId, name, kind, generated.prefix, generated.lastFour, generated.hash, JSON.stringify(scopes), expiresAt],
  );
  await writeAudit({ actor: user, action: "apikey.created", entityType: "api_key", entityId: id, metadata: { kind, projectId, scopes } });
  const row = await dbOne<any>(
    "SELECT id, project_id, name, kind, prefix, last_four, scopes, status, last_used_at, expires_at, revoked_at, created_at FROM api_keys WHERE id = ? LIMIT 1",
    [id],
  );
  return { apiKey: serializeApiKey(row), key: generated.key };
}

export async function rotateApiKey(user: SessionUser, keyId: string): Promise<{ apiKey: any; key: string }> {
  assertPermission(user, "apikeys.manage");
  const existing = await dbOne<any>("SELECT * FROM api_keys WHERE id = ? AND user_id = ? LIMIT 1", [keyId, user.id]);
  if (!existing) throw new ProjectError(404, "API_KEY_NOT_FOUND", "API key not found.");
  if (existing.kind === "widget") throw new ProjectError(409, "USE_CHATBOT_ROTATE", "Rotate widget keys from the chatbot settings.");
  const generated = generateApiKey(existing.kind);
  await dbExec(
    `UPDATE api_keys SET key_hash = ?, prefix = ?, last_four = ?, status = 'active', revoked_at = NULL, last_used_at = NULL, last_used_ip = NULL WHERE id = ? AND user_id = ?`,
    [generated.hash, generated.prefix, generated.lastFour, keyId, user.id],
  );
  await writeAudit({ actor: user, action: "apikey.rotated", entityType: "api_key", entityId: keyId, metadata: { kind: existing.kind } });
  const row = await dbOne<any>(
    "SELECT id, project_id, name, kind, prefix, last_four, scopes, status, last_used_at, expires_at, revoked_at, created_at FROM api_keys WHERE id = ? LIMIT 1",
    [keyId],
  );
  return { apiKey: serializeApiKey(row), key: generated.key };
}

export async function revokeApiKey(user: SessionUser, keyId: string): Promise<void> {
  assertPermission(user, "apikeys.manage");
  const existing = await dbOne<any>("SELECT id, status FROM api_keys WHERE id = ? AND user_id = ? LIMIT 1", [keyId, user.id]);
  if (!existing) throw new ProjectError(404, "API_KEY_NOT_FOUND", "API key not found.");
  await dbExec("UPDATE api_keys SET status = 'revoked', revoked_at = COALESCE(revoked_at, NOW(3)) WHERE id = ? AND user_id = ?", [keyId, user.id]);
  await writeAudit({ actor: user, action: "apikey.revoked", entityType: "api_key", entityId: keyId });
}

export interface ApiKeyContext {
  userId: string;
  keyId: string;
  projectId: string | null;
  kind: string;
  scopes: string[];
}

/**
 * Authenticates a server-side secret API key against a required scope.
 * Keys with an empty scopes array are treated as unrestricted (legacy keys).
 */
export async function authenticateSecretApiKey(
  rawKey: string | null | undefined,
  requiredScope?: string,
  meta?: { ip?: string | null },
): Promise<ApiKeyContext> {
  const key = String(rawKey ?? "").trim();
  if (!key || key.length < 20 || key.length > 200 || !key.startsWith("ava_sec_")) {
    throw new ProjectError(401, "INVALID_API_KEY", "A valid secret API key is required in the Authorization: Bearer header.");
  }
  const row = await dbOne<any>(
    `SELECT k.id, k.user_id, k.project_id, k.kind, k.scopes, k.status, k.expires_at, k.revoked_at, u.status AS owner_status,
            p.status AS project_status, p.deleted_at AS project_deleted_at
     FROM api_keys k JOIN users u ON u.id = k.user_id LEFT JOIN projects p ON p.id = k.project_id
     WHERE k.key_hash = ? LIMIT 1`,
    [sha256Hex(key)],
  );
  if (!row) throw new ProjectError(401, "INVALID_API_KEY", "API key is invalid.");
  if (row.kind !== "secret") throw new ProjectError(401, "INVALID_API_KEY", "Use a secret API key for server-side requests.");
  if (row.status !== "active" || row.revoked_at) throw new ProjectError(401, "API_KEY_REVOKED", "API key has been revoked.");
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) throw new ProjectError(401, "API_KEY_EXPIRED", "API key has expired.");
  if (row.owner_status !== "active") throw new ProjectError(403, "ACCOUNT_INACTIVE", "The API key owner account is not active.");
  if (row.project_id && (row.project_deleted_at || row.project_status !== "active")) {
    throw new ProjectError(403, "PROJECT_INACTIVE", "The project linked to this API key is not active.");
  }
  const scopes = parseJsonColumn<string[]>(row.scopes, []);
  if (requiredScope && scopes.length > 0 && !scopes.includes(requiredScope)) {
    throw new ProjectError(403, "INSUFFICIENT_SCOPE", `This API key does not have the required scope: ${requiredScope}.`);
  }
  await dbExec("UPDATE api_keys SET last_used_at = NOW(3), last_used_ip = ? WHERE id = ?", [meta?.ip?.slice(0, 64) ?? null, row.id]).catch(() => undefined);
  return { userId: row.user_id, keyId: row.id, projectId: row.project_id ?? null, kind: row.kind, scopes };
}
