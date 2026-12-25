import { createApiKey, listApiKeys } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson, ApiError } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const projectId = new URL(request.url).searchParams.get("projectId");
    return json({ apiKeys: await listApiKeys(user.id, projectId) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const name = typeof body.name === "string" ? body.name : "";
    if (!name.trim()) throw new ApiError(400, "INVALID_NAME", "Key name is required.");
    const kind = body.kind === "public" ? "public" : "secret";
    const scopes = Array.isArray(body.scopes) ? body.scopes.filter((s): s is string => typeof s === "string") : undefined;
    const projectId = typeof body.projectId === "string" && body.projectId ? body.projectId : null;
    const expiresAt = typeof body.expiresAt === "string" && body.expiresAt ? body.expiresAt : null;
    const result = await createApiKey(user, { name, projectId, kind, scopes, expiresAt });
    return json(result, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
