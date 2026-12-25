import { rotateChatbotKey } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request);
    const kind = body.kind === "widget" || body.kind === "api" ? body.kind : null;
    if (!kind) throw new ApiError(400, "INVALID_KIND", "Kind must be widget or api.");
    const rotated = await rotateChatbotKey(user, id, kind);
    return json({ rotated });
  } catch (error) {
    return handleError(error);
  }
}
