import { setChatbotStatus } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request);
    const status = body.status === "active" || body.status === "disabled" ? body.status : null;
    if (!status) throw new ApiError(400, "INVALID_STATUS", "Status must be active or disabled.");
    return json({ chatbot: await setChatbotStatus(user, id, status) });
  } catch (error) {
    return handleError(error);
  }
}
