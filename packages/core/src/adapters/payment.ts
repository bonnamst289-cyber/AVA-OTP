import { dbOne } from "../db";
import { ConfigurationError } from "../env";
import { getProviderDefinition, getProviderRuntimeConfig, missingRequiredFields, resolvePaymentProvider } from "../providers";
import { safeEqualString } from "../crypto";

export type PaymentProviderName = "mock" | "uddoktapay";
export type NormalizedPaymentStatus = "completed" | "pending" | "failed" | "cancelled";

export class PaymentProviderError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "PaymentProviderError";
    this.code = code;
  }
}

export interface PaymentCheckoutInput {
  transactionId: string;
  amount: number;
  currency: string;
  fullName: string;
  email: string;
  returnUrl: string;
  cancelUrl: string;
  webhookUrl?: string;
  metadata: Record<string, string>;
}

export interface PaymentCheckoutResult {
  provider: PaymentProviderName;
  providerInvoiceId: string | null;
  checkoutUrl: string;
}

export interface PaymentVerificationResult {
  provider: PaymentProviderName;
  status: NormalizedPaymentStatus;
  providerInvoiceId: string;
  providerTransactionId: string | null;
  amount: number | null;
  fee: number | null;
  chargedAmount: number | null;
  paymentMethod: string | null;
  senderNumber: string | null;
  metadata: Record<string, unknown>;
  rawStatus: string;
}

function uddoktaBase(baseUrl: unknown): string {
  return String(baseUrl ?? "").trim().replace(/\/+$/, "").replace(/\/api$/i, "");
}

async function uddoktaConfig(): Promise<Record<string, any>> {
  const def = getProviderDefinition("uddoktapay");
  const config = await getProviderRuntimeConfig("uddoktapay");
  const missing = missingRequiredFields(def, config);
  if (missing.length > 0) throw new ConfigurationError(`UddoktaPay is not configured. Missing: ${missing.join(", ")}`);
  return config;
}

function parseMetadata(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export async function createPaymentCheckout(input: PaymentCheckoutInput): Promise<PaymentCheckoutResult> {
  const provider = await resolvePaymentProvider();
  if (provider === "mock") {
    const providerInvoiceId = `MOCK-${input.transactionId}`;
    return {
      provider: "mock",
      providerInvoiceId,
      checkoutUrl: `${input.returnUrl.split("/api/")[0]}/mock-pay?invoice_id=${encodeURIComponent(providerInvoiceId)}`,
    };
  }

  const config = await uddoktaConfig();
  const base = uddoktaBase(config.baseUrl);
  let response: Response;
  try {
    response = await fetch(`${base}/api/checkout-v2`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "RT-UDDOKTAPAY-API-KEY": String(config.apiKey),
      },
      body: JSON.stringify({
        full_name: input.fullName,
        email: input.email,
        amount: input.amount.toFixed(2),
        metadata: { ...input.metadata, transaction_id: input.transactionId },
        redirect_url: input.returnUrl,
        return_type: "GET",
        cancel_url: input.cancelUrl,
        webhook_url: input.webhookUrl || undefined,
      }),
      signal: AbortSignal.timeout(30_000),
      redirect: "manual",
    });
  } catch (error) {
    throw new PaymentProviderError("PAYMENT_PROVIDER_UNREACHABLE", `Could not reach UddoktaPay: ${error instanceof Error ? error.message : "network error"}`);
  }
  const text = await response.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok || !body || body.status !== true || typeof body.payment_url !== "string" || !/^https?:\/\//i.test(body.payment_url)) {
    const detail = typeof body?.message === "string" ? body.message.slice(0, 200) : `HTTP ${response.status}`;
    throw new PaymentProviderError("PAYMENT_INIT_FAILED", `UddoktaPay could not create the checkout: ${detail}`);
  }
  return { provider: "uddoktapay", providerInvoiceId: null, checkoutUrl: body.payment_url };
}

export async function verifyPaymentInvoice(provider: PaymentProviderName, invoiceId: string): Promise<PaymentVerificationResult> {
  if (!invoiceId || invoiceId.length > 191) {
    throw new PaymentProviderError("INVALID_INVOICE", "A valid invoice_id is required.");
  }

  if (provider === "mock") {
    const tx = await dbOne<any>("SELECT * FROM payment_transactions WHERE provider = 'mock' AND provider_invoice_id = ? LIMIT 1", [invoiceId]);
    if (!tx) {
      return {
        provider: "mock", status: "failed", providerInvoiceId: invoiceId, providerTransactionId: null,
        amount: null, fee: null, chargedAmount: null, paymentMethod: null, senderNumber: null, metadata: {}, rawStatus: "not_found",
      };
    }
    let mockStatus = "pending";
    try {
      const payload = typeof tx.provider_payload === "string" ? JSON.parse(tx.provider_payload) : tx.provider_payload;
      mockStatus = String(payload?.mockStatus ?? payload?.mock_status ?? "pending").toLowerCase();
    } catch {
      mockStatus = "pending";
    }
    const status: NormalizedPaymentStatus = mockStatus === "completed" ? "completed" : mockStatus === "cancelled" ? "cancelled" : mockStatus === "failed" ? "failed" : "pending";
    return {
      provider: "mock",
      status,
      providerInvoiceId: invoiceId,
      providerTransactionId: status === "completed" ? `MOCKTRX-${tx.id.slice(0, 8)}` : null,
      amount: Number(tx.amount),
      fee: 0,
      chargedAmount: Number(tx.amount),
      paymentMethod: status === "completed" ? "Mock Gateway" : null,
      senderNumber: null,
      metadata: { transaction_id: tx.id },
      rawStatus: mockStatus,
    };
  }

  const config = await uddoktaConfig();
  const base = uddoktaBase(config.baseUrl);
  let response: Response;
  try {
    response = await fetch(`${base}/api/verify-payment`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "RT-UDDOKTAPAY-API-KEY": String(config.apiKey),
      },
      body: JSON.stringify({ invoice_id: invoiceId }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new PaymentProviderError("PAYMENT_VERIFY_UNREACHABLE", `Could not reach UddoktaPay verification: ${error instanceof Error ? error.message : "network error"}`);
  }
  const text = await response.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok || !body) {
    throw new PaymentProviderError("PAYMENT_VERIFY_FAILED", `UddoktaPay verification failed (HTTP ${response.status}).`);
  }
  const rawStatus = String(body.status ?? "").toLowerCase();
  const status: NormalizedPaymentStatus =
    rawStatus === "completed" ? "completed" : rawStatus === "pending" ? "pending" : rawStatus === "cancelled" || rawStatus === "canceled" ? "cancelled" : "failed";
  const toNumberOrNull = (v: unknown): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  return {
    provider: "uddoktapay",
    status,
    providerInvoiceId: String(body.invoice_id ?? invoiceId),
    providerTransactionId: body.transaction_id ? String(body.transaction_id) : null,
    amount: toNumberOrNull(body.amount),
    fee: toNumberOrNull(body.fee),
    chargedAmount: toNumberOrNull(body.charged_amount),
    paymentMethod: body.payment_method ? String(body.payment_method).slice(0, 60) : null,
    senderNumber: body.sender_number ? String(body.sender_number).slice(0, 30) : null,
    metadata: parseMetadata(body.metadata),
    rawStatus,
  };
}

/**
 * Validates the RT-UDDOKTAPAY-API-KEY header on IPN/webhook requests against the
 * configured key. Only a valid key followed by Verify Payment can complete an order.
 */
export async function isValidUddoktaWebhookKey(provided: string | null | undefined): Promise<boolean> {
  if (!provided) return false;
  const config = await uddoktaConfig();
  return safeEqualString(provided, String(config.apiKey));
}
