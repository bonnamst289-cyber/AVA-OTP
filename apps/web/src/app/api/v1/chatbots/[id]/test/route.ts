import { testChatbotMessage } from "@ava-otp/core";
import { assertSameOrigin, ApiError, clientMeta, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request);
    const message = typeof body.message === "string" ? body.message : "";
    if (!message.trim()) throw new ApiError(400, "EMPTY_MESSAGE", "Message is required.");
    const meta = clientMeta(request);
    const result = await testChatbotMessage(user, id, {
      message,
      conversationId: typeof body.conversationId === "string" ? body.conversationId : null,
      visitorId: typeof body.visitorId === "string" ? body.visitorId : null,
      pageUrl: typeof body.pageUrl === "string" ? body.pageUrl : null,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return json(result);
  } catch (error) {
    return handleError(error);
  }
}
