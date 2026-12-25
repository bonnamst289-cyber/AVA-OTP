import { createProject, listProjects } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson, ApiError } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    return json({ projects: await listProjects(user.id) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const name = typeof body.name === "string" ? body.name : "";
    if (!name.trim()) throw new ApiError(400, "INVALID_NAME", "Project name is required.");
    const project = await createProject(user, {
      name,
      description: typeof body.description === "string" ? body.description : null,
    });
    return json({ project }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
