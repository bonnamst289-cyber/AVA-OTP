import { NextResponse } from "next/server";

export function widgetCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

export function withWidgetCors(response: NextResponse, request: Request): NextResponse {
  const headers = widgetCorsHeaders(request);
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}

export function widgetPreflight(request: Request): Response {
  return new Response(null, { status: 204, headers: widgetCorsHeaders(request) });
}
