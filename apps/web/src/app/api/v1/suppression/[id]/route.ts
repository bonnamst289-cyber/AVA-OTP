import { removeSuppressionNumber } from "@ava-otp/core";
import { assertSameOrigin, handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    await removeSuppressionNumber(user, id);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
