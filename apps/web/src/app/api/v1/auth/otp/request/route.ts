import { requestLoginOtp } from "@ava-otp/core";
import { assertSameOrigin, clientMeta, handleError, json, readJson } from "@/lib/http";
import { ApiError } from "@/lib/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await readJson(request);
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    if (phone.length < 5 || phone.length > 30) throw new ApiError(400, "INVALID_PHONE", "Enter a valid mobile number.");
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : undefined;
    const purpose = body.purpose === "signup" ? "signup" : "login";
    const result = await requestLoginOtp({ phone, name, purpose, meta: clientMeta(request) });
    return json(result);
  } catch (error) {
    return handleError(error);
  }
}
