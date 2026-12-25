import { createCampaign, listCampaigns } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, queryInt, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const url = new URL(request.url);
    const result = await listCampaigns(user.id, {
      status: url.searchParams.get("status") || undefined,
      projectId: url.searchParams.get("projectId") || undefined,
      limit: queryInt(url, "limit", 20, 100),
      offset: queryInt(url, "offset", 0, 100000),
    });
    return json(result);
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const campaign = await createCampaign(user, {
      name: body.name as string | undefined,
      projectId: (body.projectId as string | null | undefined) ?? null,
      campaignType: body.campaignType as string | undefined,
      timezone: body.timezone as string | undefined,
      quietHoursStart: (body.quietHoursStart as string | null | undefined) ?? null,
      quietHoursEnd: (body.quietHoursEnd as string | null | undefined) ?? null,
      maxRetries: body.maxRetries as number | undefined,
      maxConcurrent: body.maxConcurrent as number | undefined,
      consentConfirmed: Boolean(body.consentConfirmed),
      consentText: (body.consentText as string | null | undefined) ?? null,
      assetId: (body.assetId as string | null | undefined) ?? null,
      scheduledAt: (body.scheduledAt as string | null | undefined) ?? null,
    });
    return json({ campaign }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
