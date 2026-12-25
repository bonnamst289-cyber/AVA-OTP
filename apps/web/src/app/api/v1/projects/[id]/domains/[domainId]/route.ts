import { deleteProjectDomain } from "@ava-otp/core";
import { assertSameOrigin, handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string; domainId: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id, domainId } = await ctx.params;
    await deleteProjectDomain(user, id, domainId);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
