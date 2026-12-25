import { ConfigurationError, isProductionLike } from "../env";
import { newId } from "../crypto";
import { getProviderDefinition, getProviderRuntimeConfig, missingRequiredFields, smsTransportMode } from "../providers";

export type SmsProviderName = "bulksmsbd" | "mock";

export interface SmsSendInput {
  to: string;
  message: string;
  senderId?: string;
  authOnly?: boolean;
}

export interface SmsSendResult {
  provider: SmsProviderName;
  accepted: boolean;
  delivered: boolean;
  providerMessageId: string | null;
  status: "submitted" | "delivered" | "failed";
  errorCode?: string;
  errorMessage?: string;
  rawStatus?: string;
}

function sanitizeError(value: unknown): string {
  return String(value ?? "Provider rejected the request")
    .replace(/(api[_-]?key|token|password)\s*[=:]\s*\S+/gi, "$1=[redacted]")
    .slice(0, 300);
}

async function sendViaBulkSmsBd(input: SmsSendInput): Promise<SmsSendResult> {
  const def = getProviderDefinition("bulksmsbd");
  const config = await getProviderRuntimeConfig("bulksmsbd");
  const missing = missingRequiredFields(def, config);
  if (missing.length > 0) {
    throw new ConfigurationError(`BulkSMSBD is not configured. Missing: ${missing.join(", ")}`);
  }
  const baseUrl = String(config.baseUrl).replace(/\/+$/, "");
  const timeoutMs = Number(config.timeoutMs) || 15_000;
  const senderId = input.senderId || String(config.senderId);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/smsapi`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "AVA-OTP/1.0",
      },
      body: JSON.stringify({
        api_key: String(config.apiKey),
        senderid: senderId,
        number: input.to.replace(/^\+/, ""),
        message: input.message,
        type: "text",
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return {
      provider: "bulksmsbd",
      accepted: false,
      delivered: false,
      providerMessageId: null,
      status: "failed",
      errorCode: "PROVIDER_UNREACHABLE",
      errorMessage: sanitizeError(error instanceof Error ? error.message : "Network error"),
    };
  }

  let body: any = null;
  const text = await response.text().catch(() => "");
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  const responseCode = Number(body?.response_code ?? body?.code ?? 0);
  const explicitError = body?.status === "error" || body?.status === "failed" || Boolean(body?.error) || responseCode >= 1000;
  const success =
    response.ok &&
    !explicitError &&
    (responseCode === 202 ||
      body?.status === "success" ||
      body?.status === "submitted" ||
      (typeof body?.success_message === "string" && body.success_message.length > 0));

  if (!success) {
    return {
      provider: "bulksmsbd",
      accepted: false,
      delivered: false,
      providerMessageId: null,
      status: "failed",
      errorCode: response.ok ? `PROVIDER_${responseCode || "REJECTED"}` : `HTTP_${response.status}`,
      errorMessage: sanitizeError(body?.error_message ?? body?.message ?? body?.error ?? `HTTP ${response.status}`),
      rawStatus: body ? JSON.stringify({ response_code: body.response_code ?? null, status: body.status ?? null, message: body.error_message ?? body.success_message ?? null }).slice(0, 500) : undefined,
    };
  }

  const messageId = body?.sms_id ?? body?.message_id ?? body?.data?.sms_id ?? body?.data?.message_id ?? body?.request_id ?? null;
  return {
    provider: "bulksmsbd",
    accepted: true,
    // BulkSMSBD submission is not a delivery receipt. Only an explicit provider DLR can mark delivery.
    delivered: false,
    providerMessageId: messageId ? String(messageId) : null,
    status: "submitted",
    rawStatus: JSON.stringify({ response_code: body?.response_code ?? null, status: body?.status ?? "submitted" }).slice(0, 500),
  };
}

export async function sendSms(input: SmsSendInput): Promise<SmsSendResult> {
  const mode = smsTransportMode(Boolean(input.authOnly));
  if (mode === "mock") {
    if (isProductionLike()) throw new ConfigurationError("Mock SMS transport is not allowed in production.");
    return {
      provider: "mock",
      accepted: true,
      delivered: true,
      providerMessageId: `mock-sms-${newId()}`,
      status: "delivered",
      rawStatus: "simulated_test_delivery",
    };
  }
  return sendViaBulkSmsBd(input);
}

export async function sendAuthSms(input: { to: string; message: string }): Promise<SmsSendResult> {
  return sendSms({ to: input.to, message: input.message, authOnly: true });
}
