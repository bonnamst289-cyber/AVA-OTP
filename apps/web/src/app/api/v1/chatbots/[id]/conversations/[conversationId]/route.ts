import { getChatbotConversation, setChatbotConversationStatus } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string; conversationId: string }> }) {
  try {
    const user = await requireApiUser();
    const { id, conversationId } = await ctx.params;
    return json({ detail: await getChatbotConversation(user.id, id, conversationId) });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string; conversationId: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id, conversationId } = await ctx.params;
    const body = await readJson(request);
    const status = body.status === "open" || body.status === "closed" ? body.status : null;
    if (!status) throw new ApiError(400, "INVALID_STATUS", "Status must be open or closed.");
    return json({ conversation: await setChatbotConversationStatus(user, id, conversationId, status) });
  } catch (error) {
    return handleError(error);
  }
}
