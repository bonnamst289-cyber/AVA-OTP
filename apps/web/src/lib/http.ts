import { NextResponse } from "next/server";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function json(data: unknown, init?: { status?: number; headers?: Record<string, string> }): NextResponse {
  return NextResponse.json(data, {
    status: init?.status ?? 200,
    headers: { "Cache-Control": "no-store", ...(init?.headers ?? {}) },
  });
}

export function fail(status: number, code: string, message: string, details?: Record<string, unknown>): NextResponse {
  return json({ error: { code, message, ...(details ? { details } : {}) } }, { status });
}

function isErrorLike(error: unknown): error is { status: number; code: string; message: string; details?: Record<string, unknown> } {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as Record<string, unknown>;
  return typeof candidate.status === "number" && typeof candidate.code === "string" && typeof candidate.message === "string";
}

export function handleError(error: unknown): NextResponse {
  if (isErrorLike(error)) {
    const status = Math.min(599, Math.max(400, error.status));
    if (status >= 500) console.error(`[api] ${error.code}: ${error.message}`);
    return fail(status, error.code, error.message, error.details);
  }
  if (error instanceof Error && error.name === "ConfigurationError") {
    console.error(`[api] configuration error: ${error.message}`);
    return fail(503, "CONFIGURATION_REQUIRED", "This feature is not configured yet. Please try again later or contact support.");
  }
  if (error instanceof SyntaxError) {
    return fail(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  if (typeof error === "object" && error !== null && (error as { name?: string }).name === "ZodError") {
    const issues = (error as { issues?: Array<{ path?: Array<string | number>; message?: string }> }).issues ?? [];
    return fail(400, "VALIDATION_ERROR", "Please check the submitted fields.", {
      issues: issues.slice(0, 20).map((issue) => ({ path: (issue.path ?? []).join("."), message: issue.message ?? "Invalid value" })),
    });
  }
  console.error("[api] unexpected error:", error instanceof Error ? error.message : error);
  return fail(500, "INTERNAL_ERROR", "Something went wrong on our side. Please try again.");
}

export const MAX_JSON_BYTES = 2 * 1024 * 1024;

export async function readJson(request: Request, maxBytes = MAX_JSON_BYTES): Promise<Record<string, unknown>> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > maxBytes) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large.");
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw new ApiError(400, "INVALID_BODY", "Could not read request body.");
  }
  if (text.length > maxBytes) throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large.");
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ApiError(400, "INVALID_BODY", "Request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

export function clientMeta(request: Request): { ip: string | null; userAgent: string | null } {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = (forwarded || request.headers.get("x-real-ip") || request.headers.get("cf-connecting-ip") || "").trim().slice(0, 64) || null;
  const userAgent = (request.headers.get("user-agent") ?? "").slice(0, 512) || null;
  return { ip, userAgent };
}

export function appOrigin(request?: Request): string {
  const configured = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  try {
    return request ? new URL(request.url).origin : "http://localhost:3000";
  } catch {
    return "http://localhost:3000";
  }
}

/**
 * CSRF guard for cookie-authenticated mutations. Rejects cross-site browser requests.
 */
export function assertSameOrigin(request: Request): void {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    throw new ApiError(403, "CSRF_REJECTED", "Cross-site request rejected.");
  }
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      const requestHost = request.headers.get("host");
      const allowedHosts = new Set<string>();
      if (requestHost) allowedHosts.add(requestHost);
      if (process.env.APP_URL) allowedHosts.add(new URL(process.env.APP_URL).host);
      if (!allowedHosts.has(originHost)) throw new ApiError(403, "CSRF_REJECTED", "Cross-origin request rejected.");
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(403, "CSRF_REJECTED", "Cross-origin request rejected.");
    }
  }
}

export function queryInt(url: URL, name: string, fallback: number, max = 100): number {
  const raw = url.searchParams.get(name);
  const value = raw === null ? fallback : Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 0) return fallback;
  return Math.min(max, Math.trunc(value));
}

export function stringField(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  return typeof value === "string" ? value : undefined;
}
