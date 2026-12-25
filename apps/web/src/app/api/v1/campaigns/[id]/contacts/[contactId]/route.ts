import { removeCampaignContact } from "@ava-otp/core";
import { assertSameOrigin, handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string; contactId: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id, contactId } = await ctx.params;
    await removeCampaignContact(user, id, contactId);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
