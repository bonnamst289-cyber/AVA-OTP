import { getChatbotAnalytics } from "@ava-otp/core";
import { handleError, json, queryInt } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const url = new URL(request.url);
    return json({ analytics: await getChatbotAnalytics(user.id, id, queryInt(url, "days", 30, 90)) });
  } catch (error) {
    return handleError(error);
  }
}
