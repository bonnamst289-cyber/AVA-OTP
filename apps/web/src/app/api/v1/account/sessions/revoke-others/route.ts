import { revokeOtherSessions } from "@ava-otp/core";
import { assertSameOrigin, handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const revoked = await revokeOtherSessions(user.id, user.sessionId);
    return json({ ok: true, revoked });
  } catch (error) {
    return handleError(error);
  }
}
