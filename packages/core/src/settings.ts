import { dbExec, dbOne, dbQuery } from "./db";

export async function getSetting<T = unknown>(key: string, fallback: T): Promise<T> {
  const row = await dbOne<{ value_json: unknown }>("SELECT value_json FROM system_settings WHERE setting_key = ? LIMIT 1", [key]);
  if (!row) return fallback;
  const value = row.value_json;
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return value as unknown as T;
    }
  }
  return value as T;
}

export async function getNumberSetting(key: string, fallback: number): Promise<number> {
  const value = await getSetting<unknown>(key, fallback);
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export async function setSetting(key: string, value: unknown, updatedBy?: string | null, description?: string): Promise<void> {
  await dbExec(
    `INSERT INTO system_settings (setting_key, value_json, description, updated_by)
     VALUES (?, CAST(? AS JSON), ?, ?)
     ON DUPLICATE KEY UPDATE value_json = VALUES(value_json), updated_by = VALUES(updated_by),
       description = COALESCE(VALUES(description), description)`,
    [key, JSON.stringify(value ?? null), description ?? null, updatedBy ?? null],
  );
}

export async function listSettings(): Promise<Record<string, unknown>> {
  const settings = await dbQuery<{ setting_key: string; value_json: unknown }>(
    "SELECT setting_key, value_json FROM system_settings ORDER BY setting_key",
  );
  const out: Record<string, unknown> = {};
  for (const s of settings) {
    if (typeof s.value_json === "string") {
      try {
        out[s.setting_key] = JSON.parse(s.value_json);
      } catch {
        out[s.setting_key] = s.value_json;
      }
    } else {
      out[s.setting_key] = s.value_json;
    }
  }
  return out;
}

export const DEFAULT_SETTINGS: { key: string; value: unknown; description: string }[] = [
  { key: "reference.pricing.email_otp_bdt", value: 0.4, description: "Reference BDT rate per successfully delivered Email OTP" },
  { key: "reference.pricing.sms_otp_bdt", value: 0.4, description: "Reference BDT rate per successfully delivered SMS OTP" },
  { key: "reference.pricing.calling_otp_bdt", value: 1.0, description: "Reference BDT rate per completed billable Calling OTP call" },
  { key: "reference.minimum_credits.otp", value: 5000, description: "Reference minimum OTP credit purchase" },
  { key: "reference.minimum_amount.otp_bdt", value: 2000, description: "Reference minimum OTP purchase amount (BDT)" },
  { key: "reference.minimum_credits.calling", value: 1000, description: "Reference minimum calling credit purchase" },
  { key: "reference.minimum_amount.calling_bdt", value: 1000, description: "Reference minimum calling purchase amount (BDT)" },
  { key: "reference.ai.monthly_usd", value: 10, description: "Reference AI Chatbot monthly price (USD)" },
  { key: "pricing.email_otp.rate_bdt", value: 0.4, description: "Cost rate applied to billable Email OTP deliveries (BDT)" },
  { key: "pricing.sms_otp.rate_bdt", value: 0.4, description: "Cost rate applied to billable SMS OTP deliveries (BDT)" },
  { key: "pricing.calling_otp.rate_bdt", value: 1.0, description: "Cost rate applied to completed Calling OTP calls (BDT)" },
  { key: "pricing.bulk_calling.rate_bdt", value: 1.0, description: "Cost rate applied to completed Bulk Calling calls (BDT)" },
  { key: "ai.tokens_per_credit", value: 1000, description: "AI tokens represented by one chatbot credit" },
  { key: "otp.ttl_seconds", value: 600, description: "OTP validity period in seconds" },
  { key: "otp.resend_cooldown_seconds", value: 60, description: "Minimum seconds between OTP sends" },
  { key: "otp.max_attempts", value: 5, description: "Maximum incorrect verification attempts" },
  { key: "otp.code_length", value: 6, description: "OTP digit length" },
  { key: "voice.otp_script_en", value: "Your AVA OTP verification code is {code}. I repeat, {code}. This code expires in ten minutes. Do not share it with anyone.", description: "English calling OTP voice script. Use {code} for digits." },
  { key: "voice.otp_script_bn", value: "আপনার এ ভি এ ও টি পি ভেরিফিকেশন কোড হলো {code}। আবার বলছি, {code}। কোডটি দশ মিনিটের জন্য বৈধ। কারো সাথে শেয়ার করবেন না।", description: "Bangla calling OTP voice script. Use {code} for digits." },
  { key: "rate_limit.otp_send_per_minute", value: 30, description: "Per-user OTP send limit per minute" },
  { key: "rate_limit.otp_verify_per_minute", value: 30, description: "Per-user OTP verify limit per minute" },
  { key: "rate_limit.otp_recipient_per_hour", value: 10, description: "Per-recipient OTP limit per hour" },
  { key: "rate_limit.otp_project_per_minute", value: 60, description: "Per-project OTP limit per minute" },
  { key: "rate_limit.auth_per_minute", value: 10, description: "Login OTP requests per phone per minute" },
  { key: "rate_limit.chat_per_minute", value: 20, description: "Chatbot messages per visitor per minute" },
  { key: "rate_limit.webhook_test_per_hour", value: 20, description: "Webhook test deliveries per endpoint per hour" },
  { key: "site.maintenance_message", value: "AVA OTP is undergoing scheduled maintenance. Please check back shortly.", description: "Maintenance notice" },
  { key: "support.auto_notify_super_admin", value: true, description: "Notify Super Admin SMS when AI escalates a support ticket" },
  { key: "security.require_domain_verification", value: true, description: "Require domain verification for chatbot widget traffic" },
];
