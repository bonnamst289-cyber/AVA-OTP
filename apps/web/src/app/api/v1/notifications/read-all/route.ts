import { markAllNotificationsRead } from "@ava-otp/core";
import { assertSameOrigin, handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const updated = await markAllNotificationsRead(user.id);
    return json({ ok: true, updated });
  } catch (error) {
    return handleError(error);
  }
}
