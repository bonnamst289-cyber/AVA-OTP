import { replyToChatbotConversation } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request, ctx: { params: Promise<{ id: string; conversationId: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id, conversationId } = await ctx.params;
    const body = await readJson(request);
    const result = await replyToChatbotConversation(user, id, conversationId, String(body.body ?? ""));
    return json({ result });
  } catch (error) {
    return handleError(error);
  }
}
