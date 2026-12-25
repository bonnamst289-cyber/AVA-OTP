import { describe, expect, it } from "vitest";
import {
  DURATIONS,
  SERVICE_SEED,
  TIERS,
  domainMatches,
  isInQuietHours,
  isValidTimezone,
  maskEmail,
  maskPhone,
  normalizeDomain,
  normalizeEmail,
  normalizePhone,
  parseContactsCsv,
} from "@ava-otp/core";

describe("catalog seed integrity", () => {
  it("defines exactly 5 independent services, 3 tiers, and 4 durations (15 tiers / 60 options)", () => {
    expect(SERVICE_SEED).toHaveLength(5);
    expect(TIERS).toHaveLength(3);
    expect(DURATIONS).toHaveLength(4);
    expect(SERVICE_SEED.length * TIERS.length).toBe(15);
    expect(SERVICE_SEED.length * TIERS.length * DURATIONS.length).toBe(60);

    const ids = SERVICE_SEED.map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining(["email_otp", "sms_otp", "calling_otp", "bulk_calling", "ai_chatbot"]),
    );
  });
});

describe("phone, email, and domain helpers", () => {
  it("normalizes Bangladesh mobile numbers to E.164", () => {
    expect(normalizePhone("01712345678", "BD")).toBe("+8801712345678");
    expect(normalizePhone("+8801812345678", "BD")).toBe("+8801812345678");
    expect(normalizePhone("8801912345678", "BD")).toBe("+8801912345678");
    expect(normalizePhone("123", "BD")).toBeNull();
  });

  it("masks phone numbers and emails without exposing full PII", () => {
    expect(maskPhone("+8801712345678")).not.toBe("+8801712345678");
    expect(maskEmail("developer@example.com")).not.toBe("developer@example.com");
    expect(normalizeEmail("  USER@Example.COM ")).toBe("user@example.com");
    expect(normalizeEmail("not-an-email")).toBeNull();
  });

  it("normalizes and matches domains accurately", () => {
    expect(normalizeDomain("https://Sub.Example.COM/path")).toBe("sub.example.com");
    expect(domainMatches("app.example.com", "example.com")).toBe(true);
    expect(domainMatches("evil-example.com", "example.com")).toBe(false);
  });
});

describe("bulk calling CSV and quiet hours", () => {
  it("parses valid CSV contacts and tracks consent & invalid rows", () => {
    const csv = [
      "phone,name,consent",
      "01712345678,Rahim,yes",
      "+8801812345678,Karim,no",
      "invalid-phone,Bad,yes",
    ].join("\n");
    const parsed = parseContactsCsv(csv);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.invalidRows).toBe(1);
    expect(parsed.rows[0].phone).toBe("+8801712345678");
    expect(parsed.rows[0].consent).toBe("confirmed");
    expect(parsed.rows[1].consent).toBe("revoked");
  });

  it("validates timezones and quiet hours", () => {
    expect(isValidTimezone("Asia/Dhaka")).toBe(true);
    expect(isValidTimezone("Not/A_Zone")).toBe(false);
    const night = new Date("2026-01-01T20:00:00Z"); // 02:00 Asia/Dhaka
    expect(isInQuietHours("Asia/Dhaka", "21:00", "08:00", night)).toBe(true);
  });
});
