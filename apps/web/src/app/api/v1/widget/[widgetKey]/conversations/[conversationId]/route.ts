import { getVisitorConversation } from "@ava-otp/core";
import { widgetPreflight, withWidgetCors } from "@/lib/cors";
import { handleError, json } from "@/lib/http";

export async function OPTIONS(request: Request) {
  return widgetPreflight(request);
}

export async function GET(request: Request, ctx: { params: Promise<{ widgetKey: string; conversationId: string }> }) {
  try {
    const { widgetKey, conversationId } = await ctx.params;
    const url = new URL(request.url);
    const visitorId = url.searchParams.get("visitorId") ?? "";
    const sinceId = Number(url.searchParams.get("sinceId") ?? "0");
    const result = await getVisitorConversation(widgetKey, conversationId, visitorId, request.headers.get("origin"), sinceId);
    return withWidgetCors(json(result), request);
  } catch (error) {
    return withWidgetCors(handleError(error), request);
  }
}
