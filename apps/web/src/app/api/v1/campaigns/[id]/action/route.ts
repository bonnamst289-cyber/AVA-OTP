import { cancelCampaign, launchCampaign, pauseCampaign, resumeCampaign } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request);
    const action = String(body.action ?? "");
    let result: unknown;
    if (action === "launch") result = await launchCampaign(user, id);
    else if (action === "pause") result = await pauseCampaign(user, id);
    else if (action === "resume") result = await resumeCampaign(user, id);
    else if (action === "cancel") result = await cancelCampaign(user, id);
    else throw new ApiError(400, "INVALID_ACTION", "Action must be launch, pause, resume, or cancel.");
    return json({ campaign: result });
  } catch (error) {
    return handleError(error);
  }
}
