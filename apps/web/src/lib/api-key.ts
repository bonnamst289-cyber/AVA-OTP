import { authenticateSecretApiKey, type ApiKeyContext } from "@ava-otp/core";
import { ApiError, clientMeta } from "@/lib/http";

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

export async function requireSecretKey(request: Request, requiredScope?: string): Promise<ApiKeyContext> {
  const token = bearerToken(request);
  if (!token) throw new ApiError(401, "INVALID_API_KEY", "A valid secret API key is required in the Authorization: Bearer header.");
  return authenticateSecretApiKey(token, requiredScope, { ip: clientMeta(request).ip });
}
