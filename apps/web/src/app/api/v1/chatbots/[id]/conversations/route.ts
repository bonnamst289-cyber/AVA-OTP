import { listChatbotConversations } from "@ava-otp/core";
import { handleError, json, queryInt } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const url = new URL(request.url);
    const result = await listChatbotConversations(user.id, id, {
      status: url.searchParams.get("status") || undefined,
      search: url.searchParams.get("search") || undefined,
      limit: queryInt(url, "limit", 20, 100),
      offset: queryInt(url, "offset", 0, 100000),
    });
    return json(result);
  } catch (error) {
    return handleError(error);
  }
}
