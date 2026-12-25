import { enqueueTestWebhook } from "@ava-otp/core";
import { assertSameOrigin, handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const result = await enqueueTestWebhook(user.id, id);
    return json(result, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
