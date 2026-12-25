import { resendOtp, sendOtp, verifyOtp } from "@ava-otp/core";
import { assertSameOrigin, ApiError, clientMeta, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const action = body.action;
    const meta = clientMeta(request);
    if (action === "send") {
      const serviceId = typeof body.serviceId === "string" ? body.serviceId : "";
      const recipient = typeof body.recipient === "string" ? body.recipient : "";
      if (!serviceId || !recipient) throw new ApiError(400, "INVALID_INPUT", "Select a service and enter a recipient.");
      const result = await sendOtp({
        userId: user.id,
        serviceId,
        recipient,
        purpose: typeof body.purpose === "string" ? body.purpose : undefined,
        projectId: typeof body.projectId === "string" && body.projectId ? body.projectId : null,
        idempotencyKey: typeof body.idempotencyKey === "string" && body.idempotencyKey ? body.idempotencyKey : null,
        ip: meta.ip,
        language: body.language === "bn" ? "bn" : "en",
      });
      return json(result);
    }
    if (action === "resend") {
      const requestId = typeof body.requestId === "string" ? body.requestId : "";
      if (!requestId) throw new ApiError(400, "INVALID_INPUT", "Request ID is required.");
      const result = await resendOtp({ userId: user.id, requestId, ip: meta.ip });
      return json(result);
    }
    if (action === "verify") {
      const requestId = typeof body.requestId === "string" ? body.requestId : "";
      const code = typeof body.code === "string" ? body.code : "";
      if (!requestId || !/^\d{4,8}$/.test(code)) throw new ApiError(400, "INVALID_INPUT", "Enter the request ID and verification code.");
      const result = await verifyOtp({ userId: user.id, requestId, code, ip: meta.ip });
      return json(result);
    }
    throw new ApiError(400, "INVALID_ACTION", "Action must be send, resend or verify.");
  } catch (error) {
    return handleError(error);
  }
}
