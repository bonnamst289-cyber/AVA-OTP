import nodemailer from "nodemailer";
import { ConfigurationError } from "../env";
import { escapeHtml } from "../crypto";
import { emailTransportMode, getProviderDefinition, getProviderRuntimeConfig, missingRequiredFields } from "../providers";

export interface SendOtpEmailInput {
  to: string;
  code: string;
  purpose?: string | null;
  expiresInMinutes: number;
  requestId: string;
}

export interface SendOtpEmailResult {
  provider: string;
  accepted: boolean;
  messageId: string | null;
  detail?: string;
}

function renderEmail(input: SendOtpEmailInput): { subject: string; text: string; html: string } {
  const purpose = input.purpose ? ` for ${escapeHtml(input.purpose).slice(0, 80)}` : "";
  const subject = `Your AVA OTP verification code`;
  const text = [
    `Your AVA OTP verification code${purpose ? ` for ${String(input.purpose).slice(0, 80)}` : ""} is: ${input.code}`,
    "",
    `This code expires in ${input.expiresInMinutes} minutes and can be used only once.`,
    "If you did not request this code, you can safely ignore this email. Never share this code with anyone.",
    "",
    "— AVA OTP by AVA IT",
  ].join("\n");
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 12px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr><td style="background:#062a2a;padding:24px 32px;color:#ffffff;font-size:20px;font-weight:700;letter-spacing:-0.02em;">AVA OTP</td></tr>
          <tr><td style="padding:36px 32px 12px;">
            <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;">Verify your action${purpose}</h1>
            <p style="margin:0 0 24px;color:#475569;font-size:15px;line-height:1.6;">Enter this single-use code to continue. It expires in ${input.expiresInMinutes} minutes.</p>
            <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:14px;padding:22px;text-align:center;font-size:36px;letter-spacing:10px;font-weight:700;color:#065f46;font-family:Consolas,Menlo,monospace;">${escapeHtml(input.code)}</div>
            <p style="margin:24px 0 0;color:#64748b;font-size:13px;line-height:1.6;">Never share this code. AVA IT staff will never ask for your OTP. If you did not request it, ignore this email.</p>
          </td></tr>
          <tr><td style="padding:20px 32px 32px;border-top:1px solid #f1f5f9;color:#94a3b8;font-size:12px;">Request ID: ${escapeHtml(input.requestId)}<br/>AVA OTP by AVA IT</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
  return { subject, text, html };
}

export async function sendOtpEmail(input: SendOtpEmailInput): Promise<SendOtpEmailResult> {
  const mode = emailTransportMode();
  if (mode === "mock") {
    return {
      provider: "mock",
      accepted: true,
      messageId: `mock-email-${input.requestId}`,
      detail: "Simulated delivery via development email transport. Not a real email.",
    };
  }

  const def = getProviderDefinition("smtp_default");
  const config = await getProviderRuntimeConfig("smtp_default");
  const missing = missingRequiredFields(def, config);
  if (missing.length > 0) {
    throw new ConfigurationError(`SMTP email is not configured. Missing: ${missing.join(", ")}`);
  }

  const transporter = nodemailer.createTransport({
    host: String(config.host),
    port: Number(config.port),
    secure: Boolean(config.secure),
    requireTLS: Boolean(config.requireTls),
    auth: config.user ? { user: String(config.user), pass: String(config.pass ?? "") } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });

  try {
    const { subject, text, html } = renderEmail(input);
    const fromName = String(config.fromName || "AVA OTP").replace(/[\r\n"]/g, "");
    const fromEmail = String(config.fromEmail || config.user).replace(/[\r\n]/g, "");
    const info = await transporter.sendMail({
      from: { name: fromName, address: fromEmail },
      to: input.to,
      subject,
      text,
      html,
      headers: { "X-AVA-Request-ID": input.requestId, "Auto-Submitted": "auto-generated" },
    });
    const accepted = Array.isArray(info.accepted) && info.accepted.length > 0;
    return {
      provider: "smtp",
      accepted,
      messageId: info.messageId ?? null,
      detail: accepted ? "Accepted by SMTP server" : "SMTP server did not accept the recipient",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "SMTP send failed";
    throw new Error(`SMTP delivery failed: ${message.slice(0, 200)}`);
  } finally {
    transporter.close();
  }
}
