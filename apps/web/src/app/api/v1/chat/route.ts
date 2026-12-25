import { handleApiChat } from "@ava-otp/core";
import { bearerToken, requireSecretKey } from "@/lib/api-key";
import { ApiError, clientMeta, handleError, json, readJson } from "@/lib/http";

export async function POST(request: Request) {
  try {
    const keyContext = await requireSecretKey(request, "chatbot.chat");
    const token = bearerToken(request);
    if (!token) throw new ApiError(401, "INVALID_API_KEY", "A valid secret API key is required.");
    const body = await readJson(request);
    const message = typeof body.message === "string" ? body.message : "";
    if (!message.trim()) throw new ApiError(400, "EMPTY_MESSAGE", "Message is required.");
    const meta = clientMeta(request);
    const result = await handleApiChat(token, {
      message,
      conversationId: typeof body.conversationId === "string" ? body.conversationId : null,
      visitorId: typeof body.visitorId === "string" ? body.visitorId : null,
      pageUrl: typeof body.pageUrl === "string" ? body.pageUrl : null,
      ip: meta.ip,
      userAgent: meta.userAgent,
      origin: null,
    });
    return json({ projectId: keyContext.projectId, ...result });
  } catch (error) {
    return handleError(error);
  }
}
