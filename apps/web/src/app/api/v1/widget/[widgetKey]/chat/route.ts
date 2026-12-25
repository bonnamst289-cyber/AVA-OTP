import { handleWidgetChat } from "@ava-otp/core";
import { widgetPreflight, withWidgetCors } from "@/lib/cors";
import { ApiError, clientMeta, handleError, json, readJson } from "@/lib/http";

export async function OPTIONS(request: Request) {
  return widgetPreflight(request);
}

export async function POST(request: Request, ctx: { params: Promise<{ widgetKey: string }> }) {
  try {
    const { widgetKey } = await ctx.params;
    const body = await readJson(request);
    const message = typeof body.message === "string" ? body.message : "";
    if (!message.trim()) throw new ApiError(400, "EMPTY_MESSAGE", "Message is required.");
    const meta = clientMeta(request);
    const result = await handleWidgetChat(widgetKey, {
      message,
      conversationId: typeof body.conversationId === "string" ? body.conversationId : null,
      visitorId: typeof body.visitorId === "string" ? body.visitorId : null,
      pageUrl: typeof body.pageUrl === "string" ? body.pageUrl : null,
      ip: meta.ip,
      userAgent: meta.userAgent,
      origin: request.headers.get("origin"),
    });
    return withWidgetCors(json(result), request);
  } catch (error) {
    return withWidgetCors(handleError(error), request);
  }
}
