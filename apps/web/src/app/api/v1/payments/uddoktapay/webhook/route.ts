import { isValidUddoktaWebhookKey, processPaymentVerification } from "@ava-otp/core";
import { handleError, json } from "@/lib/http";

export async function POST(request: Request) {
  try {
    const provided = request.headers.get("RT-UDDOKTAPAY-API-KEY") ?? request.headers.get("rt-uddoktapay-api-key");
    if (!(await isValidUddoktaWebhookKey(provided))) {
      return json({ error: { code: "INVALID_WEBHOOK_KEY", message: "Webhook signature is not valid." } }, { status: 401 });
    }
    let payload: any = null;
    try {
      payload = await request.json();
    } catch {
      return json({ error: { code: "INVALID_JSON", message: "Webhook body must be JSON." } }, { status: 400 });
    }
    const invoiceId = typeof payload?.invoice_id === "string" ? payload.invoice_id : typeof payload?.invoiceId === "string" ? payload.invoiceId : "";
    if (!invoiceId) return json({ error: { code: "INVALID_INVOICE", message: "invoice_id is required." } }, { status: 400 });
    const verification = await processPaymentVerification({ provider: "uddoktapay", invoiceId, source: "webhook" });
    return json({ ok: true, status: verification.status, message: verification.message });
  } catch (error) {
    return handleError(error);
  }
}
