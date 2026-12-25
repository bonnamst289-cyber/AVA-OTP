import { deleteChatbotProject, getChatbotForUser, updateChatbotProject } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    return json({ chatbot: await getChatbotForUser(user.id, id) });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request);
    const patch: Record<string, unknown> = {};
    for (const key of ["name", "systemPrompt", "welcomeMessage", "language", "primaryColor", "position", "theme"]) {
      if (body[key] !== undefined) patch[key] = body[key];
    }
    if (Object.keys(patch).length === 0) throw new ApiError(400, "NO_CHANGES", "No chatbot fields were provided.");
    return json({ chatbot: await updateChatbotProject(user, id, patch as any) });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    await deleteChatbotProject(user, id);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
