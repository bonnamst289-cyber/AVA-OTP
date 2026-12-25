import { getPublicWidgetConfig } from "@ava-otp/core";
import { widgetPreflight, withWidgetCors } from "@/lib/cors";
import { handleError, json } from "@/lib/http";

export async function OPTIONS(request: Request) {
  return widgetPreflight(request);
}

export async function GET(request: Request, ctx: { params: Promise<{ widgetKey: string }> }) {
  try {
    const { widgetKey } = await ctx.params;
    const config = await getPublicWidgetConfig(widgetKey, request.headers.get("origin"));
    return withWidgetCors(json({ config }), request);
  } catch (error) {
    return withWidgetCors(handleError(error), request);
  }
}
