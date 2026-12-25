import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  ConfigurationError,
  getEncryptionKeyMaterial,
  getOtpSecretMaterial,
  getSessionSecret,
} from "./env";

export function newId(): string {
  return randomUUID();
}

export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hmacSha256Hex(key: string | Buffer, value: string): string {
  return createHmac("sha256", key).update(value).digest("hex");
}

export function safeEqualString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    // Compare against itself to keep roughly constant timing for equal-length inputs.
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

export function safeEqualHex(a: string, b: string): boolean {
  try {
    const left = Buffer.from(a, "hex");
    const right = Buffer.from(b, "hex");
    if (left.length === 0 || left.length !== right.length) return false;
    return timingSafeEqual(left, right);
  } catch {
    return false;
  }
}

/* ───────────────────────── Symmetric encryption (AES-256-GCM) ───────────────────────── */

function encryptionKey(): Buffer {
  const material = getEncryptionKeyMaterial().trim();
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(material)) {
    key = Buffer.from(material, "hex");
  } else {
    key = Buffer.from(material, "base64");
    if (key.length !== 32) {
      // Support a sufficiently long passphrase in non-production, but fail closed in production.
      key = createHash("sha256").update(material).digest();
    }
  }
  if (key.length !== 32) {
    throw new ConfigurationError("CREDENTIAL_ENCRYPTION_KEY must decode to 32 bytes (base64 or 64-char hex)");
  }
  return key;
}

/**
 * Encrypts a secret with AES-256-GCM. Output format: `v1.<iv>.<tag>.<ciphertext>`
 * with base64url components. A fresh random IV is generated for every call.
 */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Unsupported encrypted payload format");
  }
  const iv = Buffer.from(parts[1], "base64url");
  const tag = Buffer.from(parts[2], "base64url");
  const ciphertext = Buffer.from(parts[3], "base64url");
  if (iv.length !== 12 || tag.length !== 16) throw new Error("Corrupt encrypted payload");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

/* ───────────────────────── API keys & sessions ───────────────────────── */

export type ApiKeyKind = "secret" | "public" | "widget";

export interface GeneratedApiKey {
  key: string;
  prefix: string;
  lastFour: string;
  hash: string;
  kind: ApiKeyKind;
}

const KEY_PREFIX: Record<ApiKeyKind, string> = {
  secret: "ava_sec",
  public: "ava_pub",
  widget: "ava_wid",
};

export function generateApiKey(kind: ApiKeyKind = "secret"): GeneratedApiKey {
  const prefix = KEY_PREFIX[kind];
  const key = `${prefix}_${randomBytes(24).toString("base64url")}`;
  return {
    key,
    prefix: prefix.slice(0, 8),
    lastFour: key.slice(-4),
    hash: sha256Hex(key),
    kind,
  };
}

export function generateSessionToken(): string {
  return generateToken(32);
}

export function hashSessionToken(token: string): string {
  return createHmac("sha256", getSessionSecret()).update(`session:${token}`).digest("hex");
}

/* ───────────────────────── OTP derivation & verification ───────────────────────── */

function otpKey(): Buffer {
  return createHmac("sha256", getOtpSecretMaterial()).update("ava-otp:otp-key:v1").digest();
}

/**
 * Deterministically derives a cryptographically keyed numeric OTP from a request id
 * and nonce. This allows background workers to deliver the code without ever storing
 * a raw OTP in the database. The nonce is incremented on every resend, invalidating
 * the previous code.
 */
export function deriveOtp(requestId: string, nonce: number, digits = 6): string {
  const digest = createHmac("sha256", otpKey()).update(`${requestId}:${nonce}`).digest();
  const value = digest.readUInt32BE(0) % 10 ** digits;
  return value.toString().padStart(digits, "0");
}

/** Keyed verifier stored at rest. The raw code is never persisted. */
export function hashOtp(requestId: string, nonce: number, code: string): string {
  return createHmac("sha256", otpKey()).update(`verify:${requestId}:${nonce}:${code}`).digest("hex");
}

export function verifyOtpHash(requestId: string, nonce: number, code: string, expectedHash: string): boolean {
  return safeEqualHex(hashOtp(requestId, nonce, code), expectedHash);
}

/* ───────────────────────── Webhooks ───────────────────────── */

export function signWebhookPayload(secret: string, timestamp: string, rawBody: string): string {
  return hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
}

export function verifyWebhookSignature(
  secret: string,
  timestamp: string,
  rawBody: string,
  signature: string,
  toleranceSeconds = 300,
): boolean {
  const ts = Number.parseInt(timestamp, 10);
  if (!Number.isFinite(ts)) return false;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > toleranceSeconds) return false;
  const expected = signWebhookPayload(secret, timestamp, rawBody);
  return safeEqualHex(expected, signature.replace(/^sha256=/, ""));
}

/* ───────────────────────── Misc ───────────────────────── */

export function secureNumericCode(digits = 6): string {
  return randomInt(0, 10 ** digits).toString().padStart(digits, "0");
}

export function randomReference(prefix: string, length = 10): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return `${prefix}${out}`;
}

/** Deterministic UUID-shaped identifier for seeded catalog records. */
export function stableUuid(namespace: string, key: string): string {
  const hex = createHash("sha256").update(`${namespace}:${key}`).digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
