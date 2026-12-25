import { deleteProject, getProjectForUser, updateProject } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    return json(await getProjectForUser(user.id, id));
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
    const patch: { name?: string; description?: string | null; status?: "active" | "archived" } = {};
    if (typeof body.name === "string") patch.name = body.name;
    if (typeof body.description === "string" || body.description === null) patch.description = body.description as string | null;
    if (body.status === "active" || body.status === "archived") patch.status = body.status;
    const project = await updateProject(user, id, patch);
    return json({ project });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    await deleteProject(user, id);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
