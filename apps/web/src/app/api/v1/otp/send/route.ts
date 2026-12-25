import { listOtpRequests, getOtpRequestForUser, sendOtp } from "@ava-otp/core";
import { requireSecretKey } from "@/lib/api-key";
import { ApiError, clientMeta, handleError, json, readJson, queryInt } from "@/lib/http";

export async function GET(request: Request) {
  try {
    const key = await requireSecretKey(request, "otp.read");
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    if (id) return json({ request: await getOtpRequestForUser(key.userId, id) });
    const limit = queryInt(url, "limit", 20, 100);
    const offset = queryInt(url, "offset", 0, 100000);
    const page = await listOtpRequests(key.userId, {
      limit,
      offset,
      serviceId: url.searchParams.get("serviceId") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      projectId: key.projectId ?? url.searchParams.get("projectId") ?? undefined,
    });
    return json(page);
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const key = await requireSecretKey(request, "otp.send");
    const body = await readJson(request);
    const serviceId = typeof body.serviceId === "string" ? body.serviceId : "";
    const recipient = typeof body.recipient === "string" ? body.recipient : "";
    if (!serviceId || !recipient) throw new ApiError(400, "INVALID_INPUT", "serviceId and recipient are required.");
    let projectId: string | null = key.projectId ?? null;
    if (typeof body.projectId === "string" && body.projectId) {
      if (key.projectId && body.projectId !== key.projectId) {
        throw new ApiError(403, "PROJECT_MISMATCH", "This API key is bound to a different project.");
      }
      projectId = body.projectId;
    }
    const meta = clientMeta(request);
    const result = await sendOtp({
      userId: key.userId,
      serviceId,
      recipient,
      purpose: typeof body.purpose === "string" ? body.purpose.slice(0, 160) : undefined,
      projectId,
      idempotencyKey: typeof body.idempotencyKey === "string" && body.idempotencyKey ? body.idempotencyKey : null,
      ip: meta.ip,
      language: body.language === "bn" ? "bn" : "en",
    });
    return json(result, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
