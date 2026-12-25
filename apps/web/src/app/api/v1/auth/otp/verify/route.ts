import { isStaffRole, publicUser, verifyLoginOtp } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson, ApiError, clientMeta } from "@/lib/http";
import { withSessionCookie } from "@/lib/session";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await readJson(request);
    const challengeId = typeof body.challengeId === "string" ? body.challengeId.trim() : "";
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!challengeId || !/^\d{4,8}$/.test(code)) throw new ApiError(400, "INVALID_INPUT", "Enter the verification code we sent you.");
    const result = await verifyLoginOtp({ challengeId, code, meta: clientMeta(request) });
    const response = json({
      user: publicUser(result.user),
      redirectTo: isStaffRole(result.user.roleId) ? "/staff" : "/dashboard",
    });
    return withSessionCookie(response, result.token, result.expiresAt);
  } catch (error) {
    return handleError(error);
  }
}
