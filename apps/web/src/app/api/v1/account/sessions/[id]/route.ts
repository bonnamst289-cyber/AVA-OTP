import { revokeSessionById } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json } from "@/lib/http";
import { clearSessionCookie, requireApiUser } from "@/lib/session";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const revoked = await revokeSessionById(user.id, id);
    if (!revoked) throw new ApiError(404, "SESSION_NOT_FOUND", "Session was not found or was already revoked.");
    const response = json({ ok: true });
    if (id === user.sessionId) return clearSessionCookie(response);
    return response;
  } catch (error) {
    return handleError(error);
  }
}
