import { dbExec, dbOne, dbQuery } from "./db";
import { writeAudit } from "./audit";
import { loadSessionUser, type SessionUser } from "./auth";
import { normalizeEmail, sanitizeText } from "./phone";

export class AccountError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "AccountError";
    this.status = status;
    this.code = code;
  }
}

function validTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export interface ProfilePatch {
  name?: string;
  email?: string | null;
  companyName?: string | null;
  country?: string | null;
  address?: string | null;
  timezone?: string;
  preferredLanguage?: "en" | "bn";
}

export async function updateOwnProfile(user: SessionUser, patch: ProfilePatch): Promise<SessionUser> {
  const updates: string[] = [];
  const params: unknown[] = [];
  if (patch.name !== undefined) {
    const name = sanitizeText(String(patch.name), 120);
    if (name.length < 2) throw new AccountError(400, "INVALID_NAME", "Name must be at least 2 characters long.");
    updates.push("name = ?");
    params.push(name);
  }
  if (patch.email !== undefined) {
    let email: string | null = null;
    if (patch.email !== null && String(patch.email).trim() !== "") {
      email = normalizeEmail(String(patch.email));
      if (!email) throw new AccountError(400, "INVALID_EMAIL", "Enter a valid email address.");
    }
    const current = await dbOne<{ email: string | null }>("SELECT email FROM users WHERE id = ? LIMIT 1", [user.id]);
    if ((current?.email ?? null) !== email) {
      if (email) {
        const other = await dbOne<{ id: string }>("SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1", [email, user.id]);
        if (other) throw new AccountError(409, "EMAIL_IN_USE", "This email address is already used by another account.");
      }
      updates.push("email = ?", "email_verified_at = NULL");
      params.push(email);
    }
  }
  if (updates.length > 0) {
    params.push(user.id);
    await dbExec(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`, params);
  }

  const profileFields: string[] = [];
  const profileParams: unknown[] = [];
  const map: Array<[keyof ProfilePatch, string, number]> = [
    ["companyName", "company_name", 160],
    ["country", "country", 80],
    ["address", "address", 255],
  ];
  for (const [key, column, max] of map) {
    if (patch[key] !== undefined) {
      const value = patch[key] === null || patch[key] === "" ? null : sanitizeText(String(patch[key]), max) || null;
      profileFields.push(`${column} = ?`);
      profileParams.push(value);
    }
  }
  if (patch.timezone !== undefined) {
    const tz = sanitizeText(String(patch.timezone), 64);
    if (!validTimezone(tz)) throw new AccountError(400, "INVALID_TIMEZONE", "Select a valid IANA timezone.");
    profileFields.push("timezone = ?");
    profileParams.push(tz);
  }
  if (patch.preferredLanguage !== undefined) {
    if (patch.preferredLanguage !== "en" && patch.preferredLanguage !== "bn") throw new AccountError(400, "INVALID_LANGUAGE", "Language must be en or bn.");
    profileFields.push("preferred_language = ?");
    profileParams.push(patch.preferredLanguage);
  }
  if (profileFields.length > 0) {
    await dbExec("INSERT IGNORE INTO user_profiles (user_id) VALUES (?)", [user.id]);
    profileParams.push(user.id);
    await dbExec(`UPDATE user_profiles SET ${profileFields.join(", ")} WHERE user_id = ?`, profileParams);
  }
  await writeAudit({ actor: user, action: "account.profile_updated", entityType: "user", entityId: user.id });
  const refreshed = await loadSessionUser(user.id);
  if (!refreshed) throw new AccountError(500, "ACCOUNT_UNAVAILABLE", "Unable to reload account.");
  return refreshed;
}

export async function getOwnProfile(userId: string) {
  const row = await dbOne<any>(
    `SELECT u.id, u.name, u.email, u.phone, u.email_verified_at, u.phone_verified_at, u.avatar_url,
            p.company_name, p.country, p.address, p.timezone, p.preferred_language
     FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ? LIMIT 1`,
    [userId],
  );
  if (!row) throw new AccountError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: Boolean(row.email_verified_at),
    phone: row.phone,
    phoneVerified: Boolean(row.phone_verified_at),
    avatarUrl: row.avatar_url,
    companyName: row.company_name ?? null,
    country: row.country ?? null,
    address: row.address ?? null,
    timezone: row.timezone ?? "Asia/Dhaka",
    preferredLanguage: row.preferred_language ?? "en",
  };
}

export async function listOwnLoginHistory(userId: string, limit = 50) {
  const rows = await dbQuery<any>(
    `SELECT id, method, status, ip_address, user_agent, failure_reason, created_at
     FROM login_history WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`,
    [userId, Math.min(100, Math.max(1, limit))],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    method: r.method,
    status: r.status,
    ipAddress: r.ip_address,
    userAgent: r.user_agent,
    failureReason: r.failure_reason,
    createdAt: r.created_at,
  }));
}
