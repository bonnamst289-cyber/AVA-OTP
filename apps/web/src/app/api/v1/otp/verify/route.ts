import { verifyOtp } from "@ava-otp/core";
import { requireSecretKey } from "@/lib/api-key";
import { ApiError, clientMeta, handleError, json, readJson } from "@/lib/http";

export async function POST(request: Request) {
  try {
    const key = await requireSecretKey(request, "otp.verify");
    const body = await readJson(request);
    const requestId = typeof body.requestId === "string" ? body.requestId.trim() : "";
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!requestId || !/^\d{4,8}$/.test(code)) throw new ApiError(400, "INVALID_INPUT", "requestId and code are required.");
    const result = await verifyOtp({ userId: key.userId, requestId, code, ip: clientMeta(request).ip });
    return json(result);
  } catch (error) {
    return handleError(error);
  }
}
