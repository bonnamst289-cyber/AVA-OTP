import { verifyProjectDomain } from "@ava-otp/core";
import { assertSameOrigin, handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request, ctx: { params: Promise<{ id: string; domainId: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id, domainId } = await ctx.params;
    const result = await verifyProjectDomain(user, id, domainId);
    return json(result);
  } catch (error) {
    return handleError(error);
  }
}
