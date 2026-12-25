import { markNotificationRead } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const updated = await markNotificationRead(user.id, id);
    if (!updated) throw new ApiError(404, "NOTIFICATION_NOT_FOUND", "Notification was not found or is already read.");
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
