import { deleteWebhookEndpoint, updateWebhookEndpoint } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request);
    const patch: Record<string, unknown> = {};
    if (typeof body.url === "string") patch.url = body.url;
    if (typeof body.description === "string" || body.description === null) patch.description = body.description;
    if (Array.isArray(body.events)) patch.events = body.events;
    if (body.status === "active" || body.status === "disabled") patch.status = body.status;
    if (typeof body.projectId === "string" || body.projectId === null) patch.projectId = body.projectId;
    await updateWebhookEndpoint(user, id, patch);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    await deleteWebhookEndpoint(user, id);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
