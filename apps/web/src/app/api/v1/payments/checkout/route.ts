import crypto from "node:crypto";
import { createCheckout } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const packageDurationId = typeof body.packageDurationId === "string" ? body.packageDurationId.trim() : "";
    if (!packageDurationId) throw new ApiError(400, "INVALID_PACKAGE", "Select a package duration to purchase.");
    const idempotencyKey =
      typeof body.idempotencyKey === "string" && body.idempotencyKey.trim().length >= 8
        ? body.idempotencyKey.trim().slice(0, 100)
        : crypto.randomUUID();
    const result = await createCheckout(user, { packageDurationId, idempotencyKey });
    return json(result, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
