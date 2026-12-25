import { createChatbotProject, listChatbotProjects } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    return json({ chatbots: await listChatbotProjects(user.id) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const input: Record<string, unknown> = {
      name: body.name,
      projectId: body.projectId,
    };
    for (const key of ["systemPrompt", "welcomeMessage", "language", "primaryColor", "position", "theme"]) {
      if (body[key] !== undefined) input[key] = body[key];
    }
    const result = await createChatbotProject(user, input as any);
    return json(result, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
