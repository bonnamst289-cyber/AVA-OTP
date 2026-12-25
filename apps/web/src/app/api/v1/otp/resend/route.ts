import { resendOtp } from "@ava-otp/core";
import { requireSecretKey } from "@/lib/api-key";
import { ApiError, clientMeta, handleError, json, readJson } from "@/lib/http";

export async function POST(request: Request) {
  try {
    const key = await requireSecretKey(request, "otp.send");
    const body = await readJson(request);
    const requestId = typeof body.requestId === "string" ? body.requestId.trim() : "";
    if (!requestId) throw new ApiError(400, "INVALID_INPUT", "requestId is required.");
    const result = await resendOtp({ userId: key.userId, requestId, ip: clientMeta(request).ip });
    return json(result);
  } catch (error) {
    return handleError(error);
  }
}
