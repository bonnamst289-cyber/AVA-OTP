export type AppEnv = "development" | "test" | "staging" | "production";

export class ConfigurationError extends Error {
  readonly code = "CONFIGURATION_REQUIRED";
  constructor(message: string) {
    super(message);
    this.name = "ConfigurationError";
  }
}

export function env(name: string, fallback = ""): string {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new ConfigurationError(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function envInt(name: string, fallback: number): number {
  const raw = env(name);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function envBool(name: string, fallback = false): boolean {
  const raw = env(name).toLowerCase();
  if (!raw) return fallback;
  return ["1", "true", "yes", "on"].includes(raw);
}

export function getAppEnv(): AppEnv {
  const raw = (process.env.APP_ENV || process.env.NODE_ENV || "development").toLowerCase();
  if (raw === "production") return "production";
  if (raw === "test") return "test";
  if (raw === "staging") return "staging";
  return "development";
}

export function isProduction(): boolean {
  return getAppEnv() === "production";
}

export function isProductionLike(): boolean {
  const e = getAppEnv();
  return e === "production" || e === "staging";
}

export function isDevOrTest(): boolean {
  const e = getAppEnv();
  return e === "development" || e === "test";
}

export function getAppUrl(): string {
  return env("APP_URL", "http://localhost:3000").replace(/\/+$/, "");
}

export function getWorkerUrl(): string {
  return env("WORKER_URL", "http://localhost:3100").replace(/\/+$/, "");
}

export function getSessionTtlDays(): number {
  return Math.max(1, envInt("SESSION_TTL_DAYS", 30));
}

export function getSessionCookieName(): string {
  return env("SESSION_COOKIE_NAME", "ava_session");
}

export function getSessionSecret(): string {
  const secret = env("SESSION_SECRET");
  if (!secret) throw new ConfigurationError("Missing required environment variable: SESSION_SECRET");
  if (isProductionLike() && secret.length < 32) {
    throw new ConfigurationError("SESSION_SECRET must be at least 32 characters in production");
  }
  return secret;
}

export function getOtpSecretMaterial(): string {
  return env("OTP_SECRET") || getSessionSecret();
}

export function getEncryptionKeyMaterial(): string {
  const key = env("CREDENTIAL_ENCRYPTION_KEY");
  if (!key) throw new ConfigurationError("Missing required environment variable: CREDENTIAL_ENCRYPTION_KEY");
  return key;
}

export function getWorkerApiKey(): string {
  return env("WORKER_API_KEY");
}

export function getCronSecret(): string {
  return env("CRON_SECRET");
}

export function getPaymentProviderName(): "mock" | "uddoktapay" {
  return env("PAYMENT_PROVIDER", "mock").toLowerCase() === "uddoktapay" ? "uddoktapay" : "mock";
}

export function getEmailRateBdt(): number {
  const n = Number(env("PRICING_EMAIL_OTP_BDT", "0.4"));
  return Number.isFinite(n) && n > 0 ? n : 0.4;
}

export function getSmsRateBdt(): number {
  const n = Number(env("PRICING_SMS_OTP_BDT", "0.4"));
  return Number.isFinite(n) && n > 0 ? n : 0.4;
}

export function getCallingRateBdt(): number {
  const n = Number(env("PRICING_CALLING_OTP_BDT", "1"));
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function isMaintenanceMode(): boolean {
  return envBool("MAINTENANCE_MODE", false);
}
