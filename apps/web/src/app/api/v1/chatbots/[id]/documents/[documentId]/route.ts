import { deleteChatbotDocument } from "@ava-otp/core";
import { assertSameOrigin, handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string; documentId: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id, documentId } = await ctx.params;
    await deleteChatbotDocument(user, id, documentId);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
