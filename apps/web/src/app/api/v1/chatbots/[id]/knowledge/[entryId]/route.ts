import { deleteChatbotKnowledge, updateChatbotKnowledge } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string; entryId: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id, entryId } = await ctx.params;
    const body = await readJson(request);
    const patch: Record<string, unknown> = {};
    for (const key of ["question", "answer", "language", "status"]) if (body[key] !== undefined) patch[key] = body[key];
    if (body.sortOrder !== undefined) patch.sortOrder = Number(body.sortOrder);
    if (Object.keys(patch).length === 0) throw new ApiError(400, "NO_CHANGES", "No knowledge fields were provided.");
    return json({ entry: await updateChatbotKnowledge(user, id, entryId, patch as any) });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string; entryId: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id, entryId } = await ctx.params;
    await deleteChatbotKnowledge(user, id, entryId);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
