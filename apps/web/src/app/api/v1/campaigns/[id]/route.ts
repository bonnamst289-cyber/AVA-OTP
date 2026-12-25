import { deleteCampaign, getCampaignForUser, updateCampaign } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    return json({ campaign: await getCampaignForUser(user.id, id) });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request);
    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.projectId !== undefined) patch.projectId = body.projectId;
    if (body.campaignType !== undefined) patch.campaignType = body.campaignType;
    if (body.timezone !== undefined) patch.timezone = body.timezone;
    if (body.quietHoursStart !== undefined) patch.quietHoursStart = body.quietHoursStart;
    if (body.quietHoursEnd !== undefined) patch.quietHoursEnd = body.quietHoursEnd;
    if (body.maxRetries !== undefined) patch.maxRetries = body.maxRetries;
    if (body.maxConcurrent !== undefined) patch.maxConcurrent = body.maxConcurrent;
    if (body.consentConfirmed !== undefined) patch.consentConfirmed = Boolean(body.consentConfirmed);
    if (body.consentText !== undefined) patch.consentText = body.consentText;
    if (body.assetId !== undefined) patch.assetId = body.assetId;
    if (body.scheduledAt !== undefined) patch.scheduledAt = body.scheduledAt;
    if (Object.keys(patch).length === 0) throw new ApiError(400, "NO_CHANGES", "No campaign fields were provided.");
    return json({ campaign: await updateCampaign(user, id, patch) });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    await deleteCampaign(user, id);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
