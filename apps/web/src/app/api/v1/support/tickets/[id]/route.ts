import { getSupportTicketDetail, updateSupportTicket } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    return json(await getSupportTicketDetail(user, id));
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
    if (typeof body.status === "string") patch.status = body.status;
    if (typeof body.priority === "string") patch.priority = body.priority;
    if (typeof body.category === "string") patch.category = body.category;
    if (typeof body.subject === "string") patch.subject = body.subject;
    if (typeof body.assignedTo === "string" || body.assignedTo === null) patch.assignedTo = body.assignedTo;
    if (typeof body.projectId === "string" || body.projectId === null) patch.projectId = body.projectId;
    const ticket = await updateSupportTicket(user, id, patch);
    return json({ ticket });
  } catch (error) {
    return handleError(error);
  }
}
