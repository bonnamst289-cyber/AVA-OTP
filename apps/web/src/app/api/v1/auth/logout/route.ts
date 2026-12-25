import { revokeSessionByToken } from "@ava-otp/core";
import { assertSameOrigin, handleError, json } from "@/lib/http";
import { clearSessionCookie, getSessionToken } from "@/lib/session";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const token = await getSessionToken();
    if (token) await revokeSessionByToken(token);
    return clearSessionCookie(json({ ok: true }));
  } catch (error) {
    return handleError(error);
  }
}
