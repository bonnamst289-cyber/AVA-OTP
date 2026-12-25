import {
  dbExec,
  dbOne,
  dbQuery,
  withTransaction,
  type DbExecutor,
} from "./db";
import {
  deriveOtp,
  generateSessionToken,
  hashOtp,
  hashSessionToken,
  newId,
  safeEqualString,
  verifyOtpHash,
} from "./crypto";
import {
  ConfigurationError,
  env,
  envBool,
  getAppEnv,
  getAppUrl,
  getSessionSecret,
  getSessionTtlDays,
  isDevOrTest,
} from "./env";
import { normalizePhone, sanitizeText } from "./phone";
import { consumeRateLimit } from "./rate-limit";
import { getNumberSetting } from "./settings";
import { writeAudit } from "./audit";
import { ROLE_IDS, isStaffRole, type RoleId } from "./permissions";
import { sendAuthSms } from "./adapters/sms";

export class AuthError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "AuthError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface SessionUser {
  id: string;
  phone: string | null;
  email: string | null;
  name: string;
  roleId: string;
  roleName: string;
  avatarUrl: string | null;
  status: string;
  permissions: string[];
  phoneVerified: boolean;
  emailVerified: boolean;
  createdAt: Date;
}

export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

function asExecutor(conn: unknown): DbExecutor {
  return conn as DbExecutor;
}

async function loadPermissions(roleId: string, executor?: DbExecutor): Promise<string[]> {
  const rows = await dbQuery<{ code: string }>(
    `SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ? ORDER BY p.code`,
    [roleId],
    executor,
  );
  return rows.map((r) => r.code);
}

export async function loadSessionUser(userId: string, executor?: DbExecutor): Promise<SessionUser | null> {
  const row = await dbOne<any>(
    `SELECT u.*, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.deleted_at IS NULL LIMIT 1`,
    [userId],
    executor,
  );
  if (!row) return null;
  const permissions = await loadPermissions(row.role_id, executor);
  return {
    id: row.id,
    phone: row.phone,
    email: row.email,
    name: row.name,
    roleId: row.role_id,
    roleName: row.role_name,
    avatarUrl: row.avatar_url,
    status: row.status,
    permissions,
    phoneVerified: Boolean(row.phone_verified_at),
    emailVerified: Boolean(row.email_verified_at),
    createdAt: row.created_at,
  };
}

export function publicUser(user: SessionUser) {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    email: user.email,
    avatarUrl: user.avatarUrl,
    role: { id: user.roleId, name: user.roleName },
    permissions: user.permissions,
    status: user.status,
    phoneVerified: user.phoneVerified,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
  };
}

/* ───────────────────────── Sessions ───────────────────────── */

interface SessionRecord {
  token: string;
  sessionId: string;
  expiresAt: Date;
}

async function insertSession(
  userId: string,
  meta: RequestMeta,
  executor: DbExecutor,
): Promise<SessionRecord> {
  const token = generateSessionToken();
  const sessionId = newId();
  const expiresAt = new Date(Date.now() + getSessionTtlDays() * 86400_000);
  await dbExec(
    `INSERT INTO user_sessions (id, user_id, token_hash, ip_address, user_agent, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, NOW(3))`,
    [sessionId, userId, hashSessionToken(token), meta.ip ?? null, meta.userAgent?.slice(0, 512) ?? null, expiresAt],
    executor,
  );
  return { token, sessionId, expiresAt };
}

export async function resolveSession(token: string | undefined | null): Promise<(SessionUser & { sessionId: string }) | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  const hash = hashSessionToken(token);
  const row = await dbOne<any>(
    `SELECT s.id AS session_id, s.user_id, s.expires_at, s.revoked_at, s.last_seen_at
     FROM user_sessions s WHERE s.token_hash = ? LIMIT 1`,
    [hash],
  );
  if (!row) return null;
  if (row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  const user = await loadSessionUser(row.user_id);
  if (!user || user.status !== "active") return null;
  const lastSeen = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
  if (Date.now() - lastSeen > 5 * 60_000) {
    await dbExec("UPDATE user_sessions SET last_seen_at = NOW(3) WHERE id = ?", [row.session_id]).catch(() => undefined);
  }
  return { ...user, sessionId: row.session_id };
}

export async function listUserSessions(userId: string, currentSessionId?: string) {
  const rows = await dbQuery<any>(
    `SELECT id, ip_address, user_agent, created_at, last_seen_at, expires_at, revoked_at
     FROM user_sessions WHERE user_id = ? ORDER BY COALESCE(last_seen_at, created_at) DESC LIMIT 50`,
    [userId],
  );
  return rows.map((r) => ({
    id: r.id,
    ipAddress: r.ip_address,
    userAgent: r.user_agent,
    createdAt: r.created_at,
    lastSeenAt: r.last_seen_at,
    expiresAt: r.expires_at,
    revokedAt: r.revoked_at,
    current: r.id === currentSessionId,
  }));
}

export async function revokeSessionByToken(token: string): Promise<void> {
  if (!token) return;
  await dbExec("UPDATE user_sessions SET revoked_at = NOW(3) WHERE token_hash = ? AND revoked_at IS NULL", [hashSessionToken(token)]);
}

export async function revokeSessionById(userId: string, sessionId: string): Promise<boolean> {
  const result = await dbExec(
    "UPDATE user_sessions SET revoked_at = NOW(3) WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
    [sessionId, userId],
  );
  return result.affectedRows > 0;
}

export async function revokeOtherSessions(userId: string, keepSessionId: string): Promise<number> {
  const result = await dbExec(
    "UPDATE user_sessions SET revoked_at = NOW(3) WHERE user_id = ? AND id <> ? AND revoked_at IS NULL",
    [userId, keepSessionId],
  );
  return result.affectedRows;
}

export async function revokeAllSessions(userId: string): Promise<number> {
  const result = await dbExec("UPDATE user_sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [userId]);
  return result.affectedRows;
}

async function insertLoginHistory(
  executor: DbExecutor,
  input: { userId?: string | null; phone?: string | null; method: string; status: string; meta: RequestMeta; failureReason?: string | null },
) {
  await dbExec(
    `INSERT INTO login_history (user_id, phone, method, status, ip_address, user_agent, failure_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      input.userId ?? null,
      input.phone ?? null,
      input.method,
      input.status,
      input.meta.ip ?? null,
      input.meta.userAgent?.slice(0, 512) ?? null,
      input.failureReason ?? null,
    ],
    executor,
  );
}

/* ───────────────────────── Phone OTP login ───────────────────────── */

export interface RequestLoginOtpInput {
  phone: string;
  name?: string;
  purpose?: "login" | "signup";
  meta?: RequestMeta;
}

export interface RequestLoginOtpResult {
  challengeId: string;
  phone: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  devCode?: string;
}

function challengeCode(challengeId: string, nonce: number, length: number): string {
  return deriveOtp(challengeId, nonce, length);
}

export async function requestLoginOtp(input: RequestLoginOtpInput): Promise<RequestLoginOtpResult> {
  const phone = normalizePhone(input.phone);
  if (!phone) throw new AuthError(400, "INVALID_PHONE", "Enter a valid mobile number (Bangladesh +880 format is supported by default).");
  const meta = input.meta ?? {};

  const existing = await dbOne<{ id: string; status: string }>("SELECT id, status FROM users WHERE phone = ? LIMIT 1", [phone]);
  if (existing && existing.status !== "active") {
    throw new AuthError(403, "ACCOUNT_SUSPENDED", "This account is not active. Please contact support.");
  }

  const limitPerMinute = await getNumberSetting("rate_limit.auth_per_minute", 10);
  const rl = await consumeRateLimit("auth_otp_request", phone, limitPerMinute, 60);
  if (!rl.allowed) {
    throw new AuthError(429, "RATE_LIMITED", "Too many verification requests. Please wait and try again.", {
      retryAfterSeconds: rl.retryAfterSeconds,
    });
  }

  const cooldown = await getNumberSetting("otp.resend_cooldown_seconds", 60);
  const ttl = await getNumberSetting("otp.ttl_seconds", 600);
  const digits = Math.min(8, Math.max(4, Math.round(await getNumberSetting("otp.code_length", 6))));

  const latest = await dbOne<{ created_at: Date }>(
    "SELECT created_at FROM auth_challenges WHERE phone = ? ORDER BY created_at DESC LIMIT 1",
    [phone],
  );
  if (latest) {
    const elapsed = (Date.now() - new Date(latest.created_at).getTime()) / 1000;
    if (elapsed < cooldown) {
      throw new AuthError(429, "OTP_COOLDOWN", "Please wait before requesting another code.", {
        retryAfterSeconds: Math.ceil(cooldown - elapsed),
      });
    }
  }

  const challengeId = newId();
  const code = challengeCode(challengeId, 0, digits);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttl * 1000);
  const resendAvailableAt = new Date(now.getTime() + cooldown * 1000);
  const safeName = input.name ? sanitizeText(input.name, 120) : null;

  // Invalidate any previous pending challenge for this phone.
  await dbExec("UPDATE auth_challenges SET consumed_at = NOW(3) WHERE phone = ? AND consumed_at IS NULL", [phone]);
  await dbExec(
    `INSERT INTO auth_challenges (id, phone, purpose, name, code_hash, code_nonce, expires_at, resend_available_at, ip_address)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [challengeId, phone, input.purpose === "signup" ? "signup" : "login", safeName, hashOtp(challengeId, 0, code), expiresAt, resendAvailableAt, meta.ip ?? null],
  );

  const minutes = Math.max(1, Math.round(ttl / 60));
  const message = `AVA OTP: ${code} is your verification code. Valid for ${minutes} minutes. Never share this code with anyone.`;
  try {
    await sendAuthSms({ to: phone, message });
  } catch {
    await dbExec("UPDATE auth_challenges SET consumed_at = NOW(3) WHERE id = ?", [challengeId]);
    throw new AuthError(502, "DELIVERY_FAILED", "We could not send the verification code right now. Please try again shortly.");
  }

  const result: RequestLoginOtpResult = {
    challengeId,
    phone,
    expiresInSeconds: ttl,
    resendAfterSeconds: cooldown,
  };
  if (envBool("DEV_EXPOSE_OTP", false) && isDevOrTest()) result.devCode = code;
  return result;
}

export interface VerifyLoginOtpInput {
  challengeId: string;
  code: string;
  meta?: RequestMeta;
}

export interface LoginResult {
  user: SessionUser;
  token: string;
  expiresAt: Date;
  sessionId: string;
}

export async function verifyLoginOtp(input: VerifyLoginOtpInput): Promise<LoginResult> {
  const meta = input.meta ?? {};
  const challengeId = typeof input.challengeId === "string" ? input.challengeId.trim() : "";
  const code = typeof input.code === "string" ? input.code.replace(/\s+/g, "") : "";
  if (!challengeId || !/^\d{4,8}$/.test(code)) {
    throw new AuthError(400, "INVALID_INPUT", "Enter the verification code we sent you.");
  }

  const challenge = await dbOne<any>("SELECT * FROM auth_challenges WHERE id = ? LIMIT 1", [challengeId]);
  if (!challenge) throw new AuthError(401, "OTP_INVALID", "Invalid or expired verification code.");

  const ipLimit = await getNumberSetting("rate_limit.auth_verify_per_minute", 20);
  const rl = await consumeRateLimit("auth_otp_verify", `${challenge.phone}:${meta.ip ?? "unknown"}`, ipLimit, 60);
  if (!rl.allowed) {
    throw new AuthError(429, "RATE_LIMITED", "Too many verification attempts. Please wait and try again.", {
      retryAfterSeconds: rl.retryAfterSeconds,
    });
  }

  // Failed-attempt accounting runs in its own transaction so the error path commits.
  const outcome = await withTransaction(async (conn) => {
    const ex = asExecutor(conn);
    const fresh = await dbOne<any>("SELECT * FROM auth_challenges WHERE id = ? FOR UPDATE", [challengeId], ex);
    if (!fresh) return { kind: "invalid" as const };
    // Lock the account row inside this transaction so concurrent first-time logins
    // for the same phone cannot race to create duplicate users.
    const userByPhone = await dbOne<{ id: string; status: string }>("SELECT id, status FROM users WHERE phone = ? LIMIT 1 FOR UPDATE", [fresh.phone], ex);
    const now = new Date();
    const expired = new Date(fresh.expires_at).getTime() <= now.getTime();
    if (fresh.consumed_at || expired || fresh.attempts >= fresh.max_attempts) {
      if (!fresh.consumed_at) {
        await dbExec("UPDATE auth_challenges SET consumed_at = NOW(3) WHERE id = ?", [challengeId], ex);
      }
      await insertLoginHistory(ex, {
        userId: userByPhone?.id ?? null,
        phone: fresh.phone,
        method: "phone_otp",
        status: "failed",
        meta,
        failureReason: expired ? "expired" : "locked",
      });
      return { kind: "invalid" as const };
    }

    const matches = verifyOtpHash(challengeId, Number(fresh.code_nonce), code, fresh.code_hash);
    if (!matches) {
      const nextAttempts = Number(fresh.attempts) + 1;
      await dbExec(
        `UPDATE auth_challenges SET attempts = ?, consumed_at = CASE WHEN ? >= max_attempts THEN NOW(3) ELSE consumed_at END WHERE id = ?`,
        [nextAttempts, nextAttempts, challengeId],
        ex,
      );
      await insertLoginHistory(ex, {
        userId: userByPhone?.id ?? null,
        phone: fresh.phone,
        method: "phone_otp",
        status: "failed",
        meta,
        failureReason: "invalid_code",
      });
      return { kind: "invalid" as const };
    }

    if (userByPhone && userByPhone.status !== "active") {
      await dbExec("UPDATE auth_challenges SET consumed_at = NOW(3) WHERE id = ?", [challengeId], ex);
      await insertLoginHistory(ex, {
        userId: userByPhone.id,
        phone: fresh.phone,
        method: "phone_otp",
        status: "failed",
        meta,
        failureReason: "account_suspended",
      });
      return { kind: "suspended" as const };
    }

    let userId = userByPhone?.id ?? null;
    if (!userId) {
      userId = newId();
      const fallbackName = `Developer ${String(fresh.phone).slice(-4)}`;
      const name = fresh.name ? sanitizeText(String(fresh.name), 120) || fallbackName : fallbackName;
      await dbExec(
        `INSERT INTO users (id, phone, phone_verified_at, name, role_id, status, last_login_at)
         VALUES (?, ?, NOW(3), ?, ?, 'active', NOW(3))`,
        [userId, fresh.phone, name, ROLE_IDS.DEVELOPER],
        ex,
      );
      await dbExec("INSERT IGNORE INTO user_profiles (user_id, preferred_language, timezone) VALUES (?, 'en', 'Asia/Dhaka')", [userId], ex);
    } else {
      await dbExec("UPDATE users SET phone_verified_at = COALESCE(phone_verified_at, NOW(3)), last_login_at = NOW(3) WHERE id = ?", [userId], ex);
    }

    await dbExec("UPDATE auth_challenges SET consumed_at = NOW(3), attempts = attempts + 1 WHERE id = ?", [challengeId], ex);
    const session = await insertSession(userId, meta, ex);
    await insertLoginHistory(ex, { userId, phone: fresh.phone, method: "phone_otp", status: "success", meta });
    const user = await loadSessionUser(userId, ex);
    if (!user) throw new AuthError(500, "INTERNAL_ERROR", "Unable to load account after login.");
    await writeAudit({ actor: user, action: "auth.login", entityType: "user", entityId: user.id, ip: meta.ip, userAgent: meta.userAgent, metadata: { method: "phone_otp", newAccount: !userByPhone } }, ex);
    return { kind: "ok" as const, user, session };
  });

  if (outcome.kind === "invalid") throw new AuthError(401, "OTP_INVALID", "Invalid or expired verification code.");
  if (outcome.kind === "suspended") throw new AuthError(403, "ACCOUNT_SUSPENDED", "This account is not active. Please contact support.");
  return { user: outcome.user, token: outcome.session.token, expiresAt: outcome.session.expiresAt, sessionId: outcome.session.sessionId };
}

/* ───────────────────────── Google OAuth ───────────────────────── */

export function isGoogleConfigured(): boolean {
  return Boolean(env("GOOGLE_CLIENT_ID") && env("GOOGLE_CLIENT_SECRET"));
}

export function googleRedirectUri(): string {
  return env("GOOGLE_REDIRECT_URI", `${getAppUrl()}/api/v1/auth/google/callback`);
}

export function buildGoogleAuthUrl(state: string): string {
  if (!isGoogleConfigured()) throw new ConfigurationError("Google login is not configured.");
  const params = new URLSearchParams({
    client_id: env("GOOGLE_CLIENT_ID"),
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "online",
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export interface GoogleProfile {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string;
  picture: string | null;
}

export async function exchangeGoogleCode(code: string): Promise<GoogleProfile> {
  if (!isGoogleConfigured()) throw new ConfigurationError("Google login is not configured.");
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      code,
      client_id: env("GOOGLE_CLIENT_ID"),
      client_secret: env("GOOGLE_CLIENT_SECRET"),
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!tokenRes.ok) throw new AuthError(502, "GOOGLE_TOKEN_FAILED", "Google sign-in could not be completed.");
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) throw new AuthError(502, "GOOGLE_TOKEN_FAILED", "Google sign-in could not be completed.");
  const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!infoRes.ok) throw new AuthError(502, "GOOGLE_PROFILE_FAILED", "Google profile could not be loaded.");
  const info = (await infoRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };
  if (!info.sub) throw new AuthError(502, "GOOGLE_PROFILE_FAILED", "Google profile is incomplete.");
  return {
    sub: String(info.sub),
    email: info.email ? String(info.email).toLowerCase() : null,
    emailVerified: Boolean(info.email_verified),
    name: sanitizeText(info.name || info.email?.split("@")[0] || "Developer", 120),
    picture: info.picture ? String(info.picture).slice(0, 500) : null,
  };
}

export async function loginWithGoogleProfile(profile: GoogleProfile, meta: RequestMeta = {}): Promise<LoginResult> {
  return withTransaction(async (conn) => {
    const ex = asExecutor(conn);
    let userRow = await dbOne<any>("SELECT * FROM users WHERE google_sub = ? LIMIT 1 FOR UPDATE", [profile.sub], ex);
    if (!userRow && profile.emailVerified && profile.email) {
      const emailMatch = await dbOne<any>("SELECT * FROM users WHERE email = ? LIMIT 1 FOR UPDATE", [profile.email], ex);
      if (emailMatch && emailMatch.google_sub && emailMatch.google_sub !== profile.sub) {
        await insertLoginHistory(ex, { userId: emailMatch.id, phone: emailMatch.phone, method: "google", status: "failed", meta, failureReason: "google_account_conflict" });
        throw new AuthError(409, "GOOGLE_ACCOUNT_CONFLICT", "This email is already linked to a different Google account. Sign in with the original Google account or contact support.");
      }
      if (emailMatch) {
        await dbExec("UPDATE users SET google_sub = ?, email_verified_at = COALESCE(email_verified_at, NOW(3)), avatar_url = COALESCE(?, avatar_url) WHERE id = ?", [profile.sub, profile.picture, emailMatch.id], ex);
        emailMatch.google_sub = profile.sub;
        userRow = emailMatch;
      }
    }
    if (userRow && userRow.status !== "active") {
      await insertLoginHistory(ex, { userId: userRow.id, phone: userRow.phone, method: "google", status: "failed", meta, failureReason: "account_suspended" });
      throw new AuthError(403, "ACCOUNT_SUSPENDED", "This account is not active. Please contact support.");
    }

    let userId: string;
    let newAccount = false;
    if (!userRow) {
      newAccount = true;
      userId = newId();
      await dbExec(
        `INSERT INTO users (id, phone, email, email_verified_at, name, avatar_url, role_id, status, google_sub, last_login_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?, 'active', ?, NOW(3))`,
        [userId, profile.email, profile.emailVerified ? new Date() : null, profile.name, profile.picture, ROLE_IDS.DEVELOPER, profile.sub],
        ex,
      );
      await dbExec("INSERT IGNORE INTO user_profiles (user_id, preferred_language, timezone) VALUES (?, 'en', 'Asia/Dhaka')", [userId], ex);
    } else {
      userId = userRow.id;
      await dbExec("UPDATE users SET last_login_at = NOW(3), avatar_url = COALESCE(?, avatar_url) WHERE id = ?", [profile.picture, userId], ex);
    }

    const session = await insertSession(userId, meta, ex);
    await insertLoginHistory(ex, { userId, phone: profile.email, method: "google", status: "success", meta });
    const user = await loadSessionUser(userId, ex);
    if (!user) throw new AuthError(500, "INTERNAL_ERROR", "Unable to load account after login.");
    await writeAudit({ actor: user, action: "auth.login", entityType: "user", entityId: user.id, ip: meta.ip, userAgent: meta.userAgent, metadata: { method: "google", newAccount } }, ex);
    return { user, token: session.token, expiresAt: session.expiresAt, sessionId: session.sessionId };
  });
}

/* ───────────────────────── Staff creation & Super Admin bootstrap ───────────────────────── */

const STAFF_ROLES: RoleId[] = ["super_admin", "admin", "support_agent", "finance_manager", "technical_manager"];

export async function createOrPromoteStaff(input: {
  phone: string;
  name: string;
  roleId: RoleId;
  actor?: SessionUser;
  meta?: RequestMeta;
  executor?: DbExecutor;
}): Promise<{ userId: string; created: boolean; promoted: boolean }> {
  if (!STAFF_ROLES.includes(input.roleId)) throw new AuthError(400, "INVALID_ROLE", "Invalid staff role.");
  const phone = normalizePhone(input.phone);
  if (!phone) throw new AuthError(400, "INVALID_PHONE", "Enter a valid mobile number.");
  const name = sanitizeText(input.name, 120);
  if (!name) throw new AuthError(400, "INVALID_NAME", "Name is required.");
  const ex = input.executor;
  const existing = await dbOne<{ id: string; role_id: string; status: string }>("SELECT id, role_id, status FROM users WHERE phone = ? LIMIT 1 FOR UPDATE", [phone], ex);
  if (existing) {
    if (input.roleId === "super_admin" && existing.role_id !== "super_admin") {
      // Promotion to Super Admin is only done through the bootstrap flow.
      throw new AuthError(409, "USE_BOOTSTRAP", "Promote a Super Admin only through the secure bootstrap procedure.");
    }
    if (existing.role_id !== input.roleId) {
      await dbExec("UPDATE users SET role_id = ?, name = ? WHERE id = ?", [input.roleId, name, existing.id], ex);
      if (input.actor) {
        await writeAudit({ actor: input.actor, action: "staff.role_changed", entityType: "user", entityId: existing.id, metadata: { from: existing.role_id, to: input.roleId } }, ex);
      }
      return { userId: existing.id, created: false, promoted: true };
    }
    return { userId: existing.id, created: false, promoted: false };
  }
  const userId = newId();
  await dbExec(
    `INSERT INTO users (id, phone, phone_verified_at, name, role_id, status) VALUES (?, ?, NULL, ?, ?, 'active')`,
    [userId, phone, name, input.roleId],
    ex,
  );
  await dbExec("INSERT IGNORE INTO user_profiles (user_id, preferred_language, timezone) VALUES (?, 'en', 'Asia/Dhaka')", [userId], ex);
  if (input.actor) {
    await writeAudit({ actor: input.actor, action: "staff.created", entityType: "user", entityId: userId, metadata: { role: input.roleId } }, ex);
  }
  return { userId, created: true, promoted: false };
}

/**
 * Secure first-run Super Admin bootstrap. Requires the one-time BOOTSTRAP_TOKEN
 * and refuses to run if a Super Admin already exists. No default credentials exist.
 */
export async function bootstrapSuperAdmin(input: { token: string; phone: string; name: string }): Promise<{ userId: string }> {
  const expected = env("BOOTSTRAP_TOKEN");
  if (!expected || expected.length < 16) {
    throw new AuthError(503, "BOOTSTRAP_DISABLED", "Super Admin bootstrap is disabled until a strong BOOTSTRAP_TOKEN is configured.");
  }
  if (!input.token || !safeEqualString(input.token, expected)) {
    throw new AuthError(401, "INVALID_BOOTSTRAP_TOKEN", "Bootstrap token is invalid.");
  }
  const phone = normalizePhone(input.phone);
  if (!phone) throw new AuthError(400, "INVALID_PHONE", "Enter a valid mobile number.");
  const name = sanitizeText(input.name, 120);
  if (!name) throw new AuthError(400, "INVALID_NAME", "Name is required.");

  return withTransaction(async (conn) => {
    const ex = asExecutor(conn);
    const existingAdmin = await dbOne<{ id: string }>("SELECT id FROM users WHERE role_id = 'super_admin' LIMIT 1 FOR UPDATE", [], ex);
    if (existingAdmin) {
      throw new AuthError(409, "BOOTSTRAP_ALREADY_COMPLETED", "A Super Admin already exists. Use the admin panel or database tooling to manage staff.");
    }
    const existingUser = await dbOne<{ id: string }>("SELECT id FROM users WHERE phone = ? LIMIT 1 FOR UPDATE", [phone], ex);
    if (existingUser) {
      await dbExec("UPDATE users SET role_id = 'super_admin', name = ?, status = 'active' WHERE id = ?", [name, existingUser.id], ex);
      await writeAudit({ actor: { id: existingUser.id, roleId: "super_admin" }, action: "bootstrap.super_admin", entityType: "user", entityId: existingUser.id }, ex);
      return { userId: existingUser.id };
    }
    const userId = newId();
    await dbExec(
      `INSERT INTO users (id, phone, phone_verified_at, name, role_id, status) VALUES (?, ?, NULL, ?, 'super_admin', 'active')`,
      [userId, phone, name],
      ex,
    );
    await dbExec("INSERT IGNORE INTO user_profiles (user_id, preferred_language, timezone) VALUES (?, 'en', 'Asia/Dhaka')", [userId], ex);
    await writeAudit({ actor: { id: userId, roleId: "super_admin" }, action: "bootstrap.super_admin", entityType: "user", entityId: userId }, ex);
    return { userId };
  });
}

/** Guard helper for core services called from routes. */
export function assertPermission(user: SessionUser | null | undefined, permission: string): asserts user is SessionUser {
  if (!user) throw new AuthError(401, "UNAUTHENTICATED", "Please sign in to continue.");
  if (user.status !== "active") throw new AuthError(403, "ACCOUNT_SUSPENDED", "This account is not active.");
  if (!user.permissions.includes(permission)) throw new AuthError(403, "FORBIDDEN", "You do not have permission to perform this action.");
}

export function assertStaff(user: SessionUser | null | undefined): asserts user is SessionUser {
  if (!user) throw new AuthError(401, "UNAUTHENTICATED", "Please sign in to continue.");
  if (!isStaffRole(user.roleId)) throw new AuthError(403, "FORBIDDEN", "Staff access is required.");
  if (!user.permissions.includes("admin.dashboard.view")) throw new AuthError(403, "FORBIDDEN", "Staff access is required.");
}

export function currentEnvironmentLabel(): string {
  return getAppEnv();
}

export { getSessionSecret };
