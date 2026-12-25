import nodemailer from "nodemailer";
import { dbExec, dbOne, dbQuery } from "./db";
import { decryptSecret, encryptSecret, stableUuid } from "./crypto";
import { ConfigurationError, env, envBool, envInt, isDevOrTest, isProductionLike } from "./env";
import { writeAudit } from "./audit";
import type { SessionUser } from "./auth";

export type ProviderType = "smtp" | "sms" | "voice" | "ai" | "payment";

export interface ProviderField {
  key: string;
  label: string;
  type: "text" | "password" | "number" | "boolean" | "url";
  env?: string;
  default?: unknown;
  secret?: boolean;
  required?: boolean;
  help?: string;
}

export interface ProviderDefinition {
  type: ProviderType;
  key: string;
  name: string;
  fields: ProviderField[];
  notes: string;
  liveSupported: boolean;
}

const AI_COST_FIELDS: ProviderField[] = [
  { key: "inputCostPer1M", label: "Input cost per 1M tokens (USD)", type: "number", default: 0 },
  { key: "outputCostPer1M", label: "Output cost per 1M tokens (USD)", type: "number", default: 0 },
];

export const PROVIDER_CATALOG: ProviderDefinition[] = [
  {
    type: "smtp",
    key: "smtp_default",
    name: "SMTP Email (Primary)",
    liveSupported: true,
    notes: "Transactional email transport used for Email OTP delivery. Use a dedicated mailbox and app password where supported.",
    fields: [
      { key: "host", label: "SMTP host", type: "text", env: "SMTP_HOST", required: true },
      { key: "port", label: "SMTP port", type: "number", env: "SMTP_PORT", default: 465, required: true },
      { key: "secure", label: "Implicit TLS (SMTPS)", type: "boolean", env: "SMTP_SECURE", default: true },
      { key: "requireTls", label: "Require STARTTLS", type: "boolean", env: "SMTP_REQUIRE_TLS", default: true },
      { key: "user", label: "SMTP username", type: "text", env: "SMTP_USER", required: true },
      { key: "pass", label: "SMTP password", type: "password", env: "SMTP_PASS", secret: true, required: true },
      { key: "fromEmail", label: "From email", type: "text", env: "SMTP_FROM_EMAIL", required: true },
      { key: "fromName", label: "From name", type: "text", env: "SMTP_FROM_NAME", default: "AVA OTP" },
    ],
  },
  {
    type: "sms",
    key: "bulksmsbd",
    name: "BulkSMSBD",
    liveSupported: true,
    notes: "Official BulkSMSBD HTTP API (POST /smsapi, GET /getBalanceApi). Delivery reports depend on the provider account and are reconciled where available.",
    fields: [
      { key: "baseUrl", label: "API base URL", type: "url", env: "SMS_PROVIDER_BASE_URL", default: "https://bulksmsbd.net/api", required: true },
      { key: "apiKey", label: "API key", type: "password", env: "SMS_PROVIDER_API_KEY", secret: true, required: true },
      { key: "senderId", label: "Sender ID", type: "text", env: "SMS_PROVIDER_SENDER_ID", required: true },
      { key: "timeoutMs", label: "Timeout (ms)", type: "number", env: "SMS_PROVIDER_TIMEOUT_MS", default: 15000 },
    ],
  },
  {
    type: "sms",
    key: "mock_sms",
    name: "Mock SMS (development only)",
    liveSupported: false,
    notes: "Test transport. Delivery is simulated and never reported as real SMS delivery. Automatically blocked in production.",
    fields: [],
  },
  {
    type: "voice",
    key: "mock_voice",
    name: "Mock Voice (development only)",
    liveSupported: false,
    notes: "Test transport. Calls are simulated for local development and automated tests. Automatically blocked in production.",
    fields: [],
  },
  {
    type: "voice",
    key: "agni_voice",
    name: "Agni Systems Voice",
    liveSupported: false,
    notes: "BLOCKED for live calling until Agni Systems provides official API documentation, call initiation/status/CDR endpoints, credentials, concurrency limits and resale authorization.",
    fields: [
      { key: "baseUrl", label: "API base URL (from Agni docs)", type: "url", env: "VOICE_PROVIDER_BASE_URL" },
      { key: "apiKey", label: "API key / token", type: "password", env: "VOICE_PROVIDER_API_KEY", secret: true },
      { key: "senderId", label: "Caller ID / SIP number", type: "text", env: "VOICE_PROVIDER_SENDER_ID" },
      { key: "timeoutMs", label: "Timeout (ms)", type: "number", env: "VOICE_PROVIDER_TIMEOUT_MS", default: 20000 },
    ],
  },
  {
    type: "ai",
    key: "mock_ai",
    name: "Mock AI (development only)",
    liveSupported: false,
    notes: "Deterministic test provider. Replies are simulated and clearly marked; never enabled in production.",
    fields: [],
  },
  {
    type: "ai",
    key: "openai",
    name: "OpenAI-compatible Chat Completions",
    liveSupported: true,
    notes: "Server-side Chat Completions API. Supports OpenAI and compatible gateways by changing the base URL and model. No tools or function calls are sent.",
    fields: [
      { key: "baseUrl", label: "Base URL", type: "url", env: "OPENAI_BASE_URL", default: "https://api.openai.com/v1", required: true },
      { key: "apiKey", label: "API key", type: "password", env: "OPENAI_API_KEY", secret: true, required: true },
      { key: "model", label: "Model", type: "text", env: "OPENAI_MODEL", default: "gpt-4o-mini", required: true },
      { key: "timeoutMs", label: "Timeout (ms)", type: "number", env: "AI_TIMEOUT_MS", default: 30000 },
      { key: "maxOutputTokens", label: "Max output tokens", type: "number", env: "AI_MAX_OUTPUT_TOKENS", default: 600 },
      ...AI_COST_FIELDS,
    ],
  },
  {
    type: "ai",
    key: "gemini",
    name: "Google Gemini",
    liveSupported: true,
    notes: "Server-side Gemini generateContent API. No tools, code execution or grounding are enabled.",
    fields: [
      { key: "baseUrl", label: "Base URL", type: "url", env: "GEMINI_BASE_URL", default: "https://generativelanguage.googleapis.com/v1beta", required: true },
      { key: "apiKey", label: "API key", type: "password", env: "GEMINI_API_KEY", secret: true, required: true },
      { key: "model", label: "Model", type: "text", env: "GEMINI_MODEL", default: "gemini-2.0-flash", required: true },
      { key: "timeoutMs", label: "Timeout (ms)", type: "number", env: "AI_TIMEOUT_MS", default: 30000 },
      { key: "maxOutputTokens", label: "Max output tokens", type: "number", env: "AI_MAX_OUTPUT_TOKENS", default: 600 },
      ...AI_COST_FIELDS,
    ],
  },
  {
    type: "ai",
    key: "anthropic",
    name: "Anthropic Claude",
    liveSupported: true,
    notes: "Server-side Messages API. No tools are attached.",
    fields: [
      { key: "baseUrl", label: "Base URL", type: "url", env: "ANTHROPIC_BASE_URL", default: "https://api.anthropic.com", required: true },
      { key: "apiKey", label: "API key", type: "password", env: "ANTHROPIC_API_KEY", secret: true, required: true },
      { key: "model", label: "Model", type: "text", env: "ANTHROPIC_MODEL", default: "claude-3-5-haiku-latest", required: true },
      { key: "timeoutMs", label: "Timeout (ms)", type: "number", env: "AI_TIMEOUT_MS", default: 30000 },
      { key: "maxOutputTokens", label: "Max output tokens", type: "number", env: "AI_MAX_OUTPUT_TOKENS", default: 600 },
      ...AI_COST_FIELDS,
    ],
  },
  {
    type: "payment",
    key: "mock_gateway",
    name: "Mock Payment Gateway (development only)",
    liveSupported: false,
    notes: "Simulated gateway for local development and tests. Server-side verification is still required. Blocked in production.",
    fields: [],
  },
  {
    type: "payment",
    key: "uddoktapay",
    name: "UddoktaPay",
    liveSupported: true,
    notes: "Official Checkout V2 (POST /api/checkout-v2) and Verify Payment (POST /api/verify-payment) with RT-UDDOKTAPAY-API-KEY header. Live activation requires a saved key, a successful connectivity test and an explicit Super Admin toggle.",
    fields: [
      { key: "baseUrl", label: "Installation base URL", type: "url", env: "UDDOKTAPAY_BASE_URL", default: "https://sandbox.uddoktapay.com", required: true },
      { key: "apiKey", label: "API key", type: "password", env: "UDDOKTAPAY_API_KEY", secret: true, required: true },
      { key: "liveEnabled", label: "Live checkout enabled", type: "boolean", env: "PAYMENT_LIVE_ENABLED", default: false },
    ],
  },
];

export function getProviderDefinition(key: string): ProviderDefinition {
  const def = PROVIDER_CATALOG.find((p) => p.key === key);
  if (!def) throw new ConfigurationError(`Unknown provider: ${key}`);
  return def;
}

function coerceField(field: ProviderField, value: unknown): unknown {
  if (value === null || value === undefined || value === "") return undefined;
  if (field.type === "number") {
    const num = Number(value);
    return Number.isFinite(num) ? num : undefined;
  }
  if (field.type === "boolean") {
    if (typeof value === "boolean") return value;
    return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
  }
  return typeof value === "string" ? value.trim() : String(value);
}

function envDefault(field: ProviderField): unknown {
  if (!field.env) return field.default;
  const raw = process.env[field.env];
  if (raw === undefined || raw === "") return field.default;
  return coerceField(field, raw);
}

async function getAccountRow(key: string) {
  return dbOne<any>("SELECT * FROM provider_accounts WHERE provider_key = ? LIMIT 1", [key]);
}

/**
 * Resolves provider runtime configuration by merging environment defaults with
 * encrypted database overrides. Secret values are only ever returned to server-side
 * adapters, never to browser responses.
 */
export async function getProviderRuntimeConfig(key: string): Promise<Record<string, any>> {
  const def = getProviderDefinition(key);
  const config: Record<string, any> = {};
  for (const field of def.fields) {
    const envValue = envDefault(field);
    if (envValue !== undefined) config[field.key] = envValue;
  }
  const row = await getAccountRow(key);
  if (row?.config_encrypted) {
    try {
      const stored = JSON.parse(decryptSecret(row.config_encrypted)) as Record<string, unknown>;
      for (const field of def.fields) {
        const value = coerceField(field, stored[field.key]);
        if (value !== undefined) config[field.key] = value;
      }
    } catch {
      throw new ConfigurationError(`Stored configuration for provider ${def.name} could not be decrypted. Re-enter its credentials.`);
    }
  }
  if (key === "uddoktapay" && !isProductionLike()) {
    // In non-production the explicit env flag may enable live mode for testing.
    if (envBool("PAYMENT_LIVE_ENABLED", false)) config.liveEnabled = true;
  }
  return config;
}

export function missingRequiredFields(def: ProviderDefinition, config: Record<string, any>): string[] {
  return def.fields
    .filter((f) => f.required && !f.secret && (config[f.key] === undefined || config[f.key] === ""))
    .map((f) => f.key)
    .concat(
      def.fields
        .filter((f) => f.required && f.secret && !config[f.key])
        .map((f) => f.key),
    );
}

export async function listProviderAccountsForAdmin() {
  const rows = await dbQuery<any>("SELECT * FROM provider_accounts ORDER BY provider_type, is_default DESC, name");
  return Promise.all(
    PROVIDER_CATALOG.map(async (def) => {
      const row = rows.find((r) => r.provider_key === def.key);
      const runtime = await getProviderRuntimeConfig(def.key);
      const publicConfig: Record<string, unknown> = {};
      const secretsConfigured: Record<string, boolean> = {};
      for (const field of def.fields) {
        if (field.secret) secretsConfigured[field.key] = Boolean(runtime[field.key]);
        else publicConfig[field.key] = runtime[field.key] ?? field.default ?? null;
      }
      return {
        id: row?.id ?? null,
        type: def.type,
        key: def.key,
        name: row?.name ?? def.name,
        status: row?.status ?? "configuration_required",
        isDefault: Boolean(row?.is_default),
        liveSupported: def.liveSupported,
        notes: def.notes,
        fields: def.fields.map((f) => ({ key: f.key, label: f.label, type: f.type, secret: Boolean(f.secret), required: Boolean(f.required), help: f.help ?? null })),
        publicConfig,
        secretsConfigured,
        lastHealthStatus: row?.last_health_status ?? null,
        lastHealthMessage: row?.last_health_message ?? null,
        lastCheckedAt: row?.last_checked_at ?? null,
        updatedAt: row?.updated_at ?? null,
        configured: missingRequiredFields(def, runtime).length === 0,
      };
    }),
  );
}

export async function saveProviderConfig(input: {
  providerKey: string;
  values: Record<string, unknown>;
  actor: SessionUser;
}): Promise<void> {
  const def = getProviderDefinition(input.providerKey);
  const row = await getAccountRow(def.key);
  let stored: Record<string, unknown> = {};
  if (row?.config_encrypted) {
    try {
      stored = JSON.parse(decryptSecret(row.config_encrypted)) as Record<string, unknown>;
    } catch {
      stored = {};
    }
  }
  for (const field of def.fields) {
    if (!(field.key in input.values)) continue;
    const raw = input.values[field.key];
    if (field.secret) {
      // Blank secret means "keep existing"; explicit null means "clear".
      if (raw === null) {
        delete stored[field.key];
      } else if (typeof raw === "string" && raw.trim() !== "") {
        stored[field.key] = raw.trim();
      }
    } else {
      const coerced = coerceField(field, raw);
      if (coerced === undefined) delete stored[field.key];
      else stored[field.key] = coerced;
    }
  }
  const encrypted = encryptSecret(JSON.stringify(stored));
  const configPublic: Record<string, unknown> = {};
  for (const field of def.fields) {
    if (!field.secret && stored[field.key] !== undefined) configPublic[field.key] = stored[field.key];
  }
  const id = row?.id ?? stableUuid("provider", `${def.type}:${def.key}`);
  const nextStatus = row?.status === "disabled" ? "disabled" : "configuration_required";
  await dbExec(
    `INSERT INTO provider_accounts (id, provider_type, provider_key, name, status, config_encrypted, config_public, last_health_status, last_health_message, last_checked_at)
     VALUES (?, ?, ?, ?, ?, ?, CAST(? AS JSON), NULL, NULL, NULL)
     ON DUPLICATE KEY UPDATE config_encrypted = VALUES(config_encrypted), config_public = VALUES(config_public),
       status = VALUES(status), last_health_status = NULL, last_health_message = NULL, last_checked_at = NULL`,
    [id, def.type, def.key, row?.name ?? def.name, nextStatus, encrypted, JSON.stringify(configPublic)],
  );
  await writeAudit({
    actor: input.actor,
    action: "provider.config_updated",
    entityType: "provider_account",
    entityId: def.key,
    metadata: { fields: Object.keys(input.values), providerType: def.type },
  });
}

export async function setProviderStatus(providerKey: string, status: "active" | "disabled", actor: SessionUser): Promise<void> {
  const def = getProviderDefinition(providerKey);
  const row = await getAccountRow(providerKey);
  if (!row) throw new ConfigurationError("Provider account is not initialized.");
  if (status === "active" && providerKey === "uddoktapay") {
    const runtime = await getProviderRuntimeConfig(providerKey);
    if (missingRequiredFields(def, runtime).length > 0 || row.last_health_status !== "healthy") {
      throw new ConfigurationError("Save UddoktaPay credentials and run a successful connectivity test before enabling live checkout.");
    }
  }
  await dbExec("UPDATE provider_accounts SET status = ? WHERE provider_key = ?", [status, providerKey]);
  await writeAudit({ actor, action: "provider.status_changed", entityType: "provider_account", entityId: providerKey, metadata: { status } });
}

function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "Unknown provider error";
  return message.replace(/(api[_-]?key|password|pass|token|secret)\s*[=:]\s*\S+/gi, "$1=[redacted]").slice(0, 400);
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 15000): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs), redirect: "manual" });
}

async function runProviderHealthCheck(key: string): Promise<{ ok: boolean; message: string }> {
  const def = getProviderDefinition(key);
  const config = await getProviderRuntimeConfig(key);
  const missing = missingRequiredFields(def, config);
  if (missing.length > 0 && def.key !== "mock_sms" && def.key !== "mock_voice" && def.key !== "mock_ai" && def.key !== "mock_gateway") {
    return { ok: false, message: `Missing required fields: ${missing.join(", ")}` };
  }

  if (key === "mock_sms" || key === "mock_voice" || key === "mock_ai" || key === "mock_gateway") {
    return { ok: true, message: "Test provider is available (non-production only)." };
  }

  if (key === "smtp_default") {
    try {
      const transporter = nodemailer.createTransport({
        host: config.host,
        port: Number(config.port),
        secure: Boolean(config.secure),
        requireTLS: Boolean(config.requireTls),
        auth: config.user ? { user: config.user, pass: config.pass } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 10_000,
      });
      await transporter.verify();
      transporter.close();
      return { ok: true, message: "SMTP connection and authentication succeeded." };
    } catch (error) {
      return { ok: false, message: `SMTP check failed: ${safeErrorMessage(error)}` };
    }
  }

  if (key === "bulksmsbd") {
    try {
      const base = String(config.baseUrl).replace(/\/+$/, "");
      const res = await fetchWithTimeout(`${base}/getBalanceApi?api_key=${encodeURIComponent(String(config.apiKey))}`, { method: "GET", headers: { Accept: "application/json" } });
      if (!res.ok) return { ok: false, message: `BulkSMSBD balance check returned HTTP ${res.status}.` };
      const text = await res.text();
      let parsed: any = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      if (parsed && (parsed.status === "error" || parsed.error || (parsed.response_code && Number(parsed.response_code) >= 1000))) {
        return { ok: false, message: "BulkSMSBD rejected the credentials or request." };
      }
      return { ok: true, message: "BulkSMSBD credentials accepted; balance endpoint responded." };
    } catch (error) {
      return { ok: false, message: `BulkSMSBD check failed: ${safeErrorMessage(error)}` };
    }
  }

  if (key === "agni_voice") {
    return {
      ok: false,
      message:
        "Live Agni Systems calling is BLOCKED. Official API documentation, credentials, CDR/webhook details, concurrency limits and resale authorization are required before activation.",
    };
  }

  if (key === "openai") {
    try {
      const base = String(config.baseUrl).replace(/\/+$/, "");
      const res = await fetchWithTimeout(`${base}/models`, { headers: { Authorization: `Bearer ${config.apiKey}`, Accept: "application/json" } });
      if (!res.ok) return { ok: false, message: `OpenAI-compatible endpoint returned HTTP ${res.status}.` };
      return { ok: true, message: "AI endpoint authentication succeeded." };
    } catch (error) {
      return { ok: false, message: `AI endpoint check failed: ${safeErrorMessage(error)}` };
    }
  }

  if (key === "gemini") {
    try {
      const base = String(config.baseUrl).replace(/\/+$/, "");
      const res = await fetchWithTimeout(`${base}/models?key=${encodeURIComponent(String(config.apiKey))}`, { headers: { Accept: "application/json" } });
      if (!res.ok) return { ok: false, message: `Gemini endpoint returned HTTP ${res.status}.` };
      return { ok: true, message: "Gemini endpoint authentication succeeded." };
    } catch (error) {
      return { ok: false, message: `Gemini endpoint check failed: ${safeErrorMessage(error)}` };
    }
  }

  if (key === "anthropic") {
    try {
      const base = String(config.baseUrl).replace(/\/+$/, "");
      const res = await fetchWithTimeout(`${base}/v1/models`, { headers: { "x-api-key": String(config.apiKey), "anthropic-version": "2023-06-01", Accept: "application/json" } });
      if (!res.ok) return { ok: false, message: `Anthropic endpoint returned HTTP ${res.status}.` };
      return { ok: true, message: "Anthropic endpoint authentication succeeded." };
    } catch (error) {
      return { ok: false, message: `Anthropic endpoint check failed: ${safeErrorMessage(error)}` };
    }
  }

  if (key === "uddoktapay") {
    try {
      const base = String(config.baseUrl).replace(/\/+$/, "");
      let parsed: URL;
      try {
        parsed = new URL(base);
      } catch {
        return { ok: false, message: "UddoktaPay base URL is invalid." };
      }
      if (isProductionLike() && parsed.protocol !== "https:") return { ok: false, message: "UddoktaPay base URL must use HTTPS in production." };
      const res = await fetchWithTimeout(base, { method: "GET", headers: { Accept: "application/json" } });
      if (res.status >= 500) return { ok: false, message: `UddoktaPay installation returned HTTP ${res.status}.` };
      return {
        ok: true,
        message: "UddoktaPay API key saved and installation is reachable. Live checkout still requires an explicit enable toggle after testing in sandbox.",
      };
    } catch (error) {
      return { ok: false, message: `UddoktaPay connectivity check failed: ${safeErrorMessage(error)}` };
    }
  }

  return { ok: false, message: "No health check is implemented for this provider." };
}

export async function testProvider(
  providerKey: string,
  actor: SessionUser,
): Promise<{ ok: boolean; status: string; message: string }> {
  const def = getProviderDefinition(providerKey);
  const result = await runProviderHealthCheck(providerKey);
  const status = result.ok ? "healthy" : "unhealthy";
  const row = await getAccountRow(providerKey);
  if (row) {
    const nextAccountStatus = row.status === "disabled" ? "disabled" : result.ok ? "active" : "configuration_required";
    await dbExec(
      `UPDATE provider_accounts SET last_health_status = ?, last_health_message = ?, last_checked_at = NOW(3), status = ? WHERE provider_key = ?`,
      [status, result.message, nextAccountStatus, providerKey],
    );
    await dbExec(
      `INSERT INTO provider_events (provider_account_id, provider_type, provider_key, event_type, status, message) VALUES (?, ?, ?, 'health_check', ?, ?)`,
      [row.id, def.type, def.key, status, result.message],
    );
  }
  await writeAudit({
    actor,
    action: "provider.health_check",
    entityType: "provider_account",
    entityId: providerKey,
    metadata: { status, providerType: def.type },
  });
  return { ok: result.ok, status, message: result.message };
}

/* ───────────────────────── Runtime provider selection helpers ───────────────────────── */

export function emailTransportMode(): "smtp" | "mock" {
  const explicit = env("EMAIL_TRANSPORT", "auto").toLowerCase();
  if (explicit === "mock") {
    if (isProductionLike()) throw new ConfigurationError("Mock email transport is not allowed in production.");
    return "mock";
  }
  return "smtp";
}

export function smsTransportMode(authOnly = false): "bulksmsbd" | "mock" {
  const explicit = (authOnly ? env("AUTH_SMS_TRANSPORT", "auto") : env("SMS_PROVIDER", "mock")).toLowerCase();
  if (explicit === "mock") {
    if (isProductionLike()) throw new ConfigurationError("Mock SMS transport is not allowed in production. Configure BulkSMSBD credentials.");
    return "mock";
  }
  if (explicit === "bulksmsbd") return "bulksmsbd";
  if (explicit === "auto") return isDevOrTest() ? "mock" : "bulksmsbd";
  return isDevOrTest() ? "mock" : "bulksmsbd";
}

export function voiceTransportMode(): "mock" | "agni" {
  const mode = env("VOICE_PROVIDER", "mock").toLowerCase();
  if (mode === "agni") return "agni";
  if (isProductionLike()) throw new ConfigurationError("Mock voice provider is not allowed in production. Live calling remains blocked until an authorized provider adapter is enabled.");
  return "mock";
}

/** Returns the AI provider key that should serve chatbot requests. */
export async function resolveActiveAiProvider(preferred?: string): Promise<string> {
  const explicit = (preferred || env("AI_DEFAULT_PROVIDER", "mock")).toLowerCase();
  const liveKeys = ["openai", "gemini", "anthropic"];
  if (liveKeys.includes(explicit)) {
    const config = await getProviderRuntimeConfig(explicit);
    const def = getProviderDefinition(explicit);
    if (missingRequiredFields(def, config).length === 0) return explicit;
    if (isDevOrTest()) return env("AI_DEFAULT_PROVIDER", "mock").toLowerCase() === explicit ? "mock_ai" : explicit;
    throw new ConfigurationError(`AI provider ${explicit} is not configured. Ask the Super Admin to configure an AI provider.`);
  }
  return "mock_ai";
}

export async function resolvePaymentProvider(): Promise<"mock" | "uddoktapay"> {
  const preferred = env("PAYMENT_PROVIDER", "mock").toLowerCase();
  if (isProductionLike()) {
    if (preferred !== "uddoktapay") {
      throw new ConfigurationError("Live payment gateway is not configured. Configure UddoktaPay and enable live checkout.");
    }
  }
  if (preferred === "mock") {
    if (isProductionLike()) throw new ConfigurationError("Mock payments are not allowed in production.");
    return "mock";
  }
  const row = await getAccountRow("uddoktapay");
  const config = await getProviderRuntimeConfig("uddoktapay");
  const def = getProviderDefinition("uddoktapay");
  if (!row || row.status !== "active" || row.last_health_status !== "healthy" || missingRequiredFields(def, config).length > 0 || config.liveEnabled !== true) {
    throw new ConfigurationError("Live payments are not enabled yet. UddoktaPay credentials must be saved, tested and activated by the Super Admin.");
  }
  return "uddoktapay";
}

export async function listProviderEvents(limit = 50) {
  return dbQuery<any>(
    `SELECT e.id, e.provider_type, e.provider_key, e.event_type, e.reference_id, e.status, e.message, e.created_at
     FROM provider_events e ORDER BY e.id DESC LIMIT ?`,
    [Math.min(200, Math.max(1, limit))],
  );
}

export function providerRuntimeModeInfo() {
  return {
    email: emailTransportMode(),
    sms: smsTransportMode(false),
    voice: isProductionLike() ? "blocked" : env("VOICE_PROVIDER", "mock"),
    payment: env("PAYMENT_PROVIDER", "mock"),
    aiDefault: env("AI_DEFAULT_PROVIDER", "mock"),
    devOrTest: isDevOrTest(),
    envNotes: { SMTP_PORT: envInt("SMTP_PORT", 465) },
  };
}

export async function seedProviderRowIfMissing(def: ProviderDefinition): Promise<string> {
  return stableUuid("provider", `${def.type}:${def.key}`);
}
