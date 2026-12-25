import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  deriveOtp,
  encryptSecret,
  generateApiKey,
  generateSessionToken,
  hashOtp,
  hashSessionToken,
  newId,
  secureNumericCode,
  signWebhookPayload,
  verifyOtpHash,
  verifyWebhookSignature,
} from "@ava-otp/core";

describe("crypto & OTP engine primitives", () => {
  it("generates cryptographically valid 6-digit numeric OTP codes", () => {
    for (let i = 0; i < 20; i++) {
      const code = secureNumericCode(6);
      expect(code).toMatch(/^\d{6}$/);
    }
  });

  it("derives deterministic OTP per requestId and nonce and verifies hash securely", () => {
    const requestId = newId();
    const code = deriveOtp(requestId, 1, 6);
    expect(code).toMatch(/^\d{6}$/);
    expect(deriveOtp(requestId, 1, 6)).toBe(code);
    expect(deriveOtp(requestId, 2, 6)).not.toBe(deriveOtp(requestId, 99, 6));

    const hash = hashOtp(requestId, 1, code);
    expect(verifyOtpHash(requestId, 1, code, hash)).toBe(true);
    expect(verifyOtpHash(requestId, 1, "000000", hash)).toBe(false);
    expect(verifyOtpHash(requestId, 2, code, hash)).toBe(false);
  });

  it("encrypts and decrypts provider secrets round-trip with AES-GCM", () => {
    const secret = "sk-live-super-secret-provider-key-12345";
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(encrypted).not.toBe(secret);
    expect(decryptSecret(encrypted)).toBe(secret);
  });

  it("generates distinct API keys with hashed storage", () => {
    const sec = generateApiKey("secret");
    const wid = generateApiKey("widget");
    expect(sec.key).toMatch(/^ava_sec_/);
    expect(wid.key).toMatch(/^ava_wid_/);
    expect(sec.hash).not.toBe(sec.key);
    expect(sec.hash).toHaveLength(64);
    expect(sec.key.endsWith(sec.lastFour)).toBe(true);
  });

  it("hashes session tokens deterministically", () => {
    const token = generateSessionToken();
    const h1 = hashSessionToken(token);
    const h2 = hashSessionToken(token);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(token);
  });

  it("signs and verifies webhook HMAC payloads", () => {
    const secret = "whsec_test_secret_value";
    const ts = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ event: "otp.delivered", id: "evt_1" });
    const sig = signWebhookPayload(secret, ts, body);

    expect(verifyWebhookSignature(secret, ts, body, sig)).toBe(true);
    expect(verifyWebhookSignature(secret, ts, body + " ", sig)).toBe(false);
    expect(verifyWebhookSignature("wrong_secret", ts, body, sig)).toBe(false);
  });
});
