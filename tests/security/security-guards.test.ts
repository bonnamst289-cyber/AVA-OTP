import { describe, expect, it } from "vitest";
import {
  escapeHtml,
  isPrivateIp,
  verifyWebhookRequest,
  signWebhookPayload,
} from "@ava-otp/core";

describe("security guards", () => {
  it("escapes HTML to prevent XSS injection", () => {
    const escaped = escapeHtml('<script>alert("xss")</script>');
    expect(escaped).not.toContain("<script>");
    expect(escaped).toContain("&lt;script&gt;");
  });

  it("blocks private and loopback IP addresses for SSRF protection", () => {
    expect(isPrivateIp("127.0.0.1")).toBe(true);
    expect(isPrivateIp("10.0.0.5")).toBe(true);
    expect(isPrivateIp("192.168.1.1")).toBe(true);
    expect(isPrivateIp("172.16.0.1")).toBe(true);
    expect(isPrivateIp("169.254.169.254")).toBe(true);
    expect(isPrivateIp("8.8.8.8")).toBe(false);
  });

  it("rejects stale or tampered webhook signatures", () => {
    const secret = "whsec_security_test";
    const rawBody = JSON.stringify({ event: "payment.success", amount: 2000 });
    const nowTs = String(Math.floor(Date.now() / 1000));
    const oldTs = String(Math.floor(Date.now() / 1000) - 900);

    const validSig = signWebhookPayload(secret, nowTs, rawBody);
    expect(verifyWebhookRequest(secret, { timestamp: nowTs, signature: validSig }, rawBody, 300)).toBe(true);

    const oldSig = signWebhookPayload(secret, oldTs, rawBody);
    expect(verifyWebhookRequest(secret, { timestamp: oldTs, signature: oldSig }, rawBody, 300)).toBe(false);

    expect(verifyWebhookRequest(secret, { timestamp: nowTs, signature: validSig }, rawBody.replace("2000", "99999"), 300)).toBe(false);
  });
});
