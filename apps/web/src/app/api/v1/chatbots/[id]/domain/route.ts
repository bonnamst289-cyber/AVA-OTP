import { setChatbotDomain } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request);
    const domain = typeof body.domain === "string" && body.domain.trim() ? body.domain.trim() : null;
    return json({ chatbot: await setChatbotDomain(user, id, domain) });
  } catch (error) {
    return handleError(error);
  }
}
