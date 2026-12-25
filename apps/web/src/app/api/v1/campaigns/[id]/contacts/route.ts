import { importCampaignContacts, listCampaignContacts } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, queryInt, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const url = new URL(request.url);
    const result = await listCampaignContacts(user.id, id, {
      status: url.searchParams.get("status") || undefined,
      search: url.searchParams.get("search") || undefined,
      limit: queryInt(url, "limit", 50, 200),
      offset: queryInt(url, "offset", 0, 100000),
    });
    return json(result);
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request, 4 * 1024 * 1024);
    const csvText = typeof body.csvText === "string" ? body.csvText : "";
    const result = await importCampaignContacts(user, id, csvText);
    return json({ result });
  } catch (error) {
    return handleError(error);
  }
}
