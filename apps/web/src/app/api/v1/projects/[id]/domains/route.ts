import { addProjectDomain } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson, ApiError } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request);
    const domain = typeof body.domain === "string" ? body.domain : "";
    if (!domain.trim()) throw new ApiError(400, "INVALID_DOMAIN", "Enter a valid domain.");
    const created = await addProjectDomain(user, id, domain);
    return json({ domain: created }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
