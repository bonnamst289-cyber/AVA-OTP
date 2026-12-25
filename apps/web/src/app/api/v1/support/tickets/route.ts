import { createSupportTicket, listSupportTickets } from "@ava-otp/core";
import { decodeAttachment } from "@/lib/upload";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const url = new URL(request.url);
    const status = url.searchParams.get("status") ?? undefined;
    const priority = url.searchParams.get("priority") ?? undefined;
    const search = url.searchParams.get("search") ?? undefined;
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50));
    const result = await listSupportTickets(user, { status, priority, search, limit });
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
    const subject = typeof body.subject === "string" ? body.subject : "";
    const message = typeof body.message === "string" ? body.message : "";
    if (subject.trim().length < 4 || message.trim().length < 10) {
      throw new ApiError(400, "INVALID_INPUT", "Enter a subject and a message describing the issue.");
    }
    const attachment = decodeAttachment(body.attachment, 2 * 1024 * 1024);
    const result = await createSupportTicket(user, {
      subject,
      message,
      category: typeof body.category === "string" ? body.category : undefined,
      priority: typeof body.priority === "string" ? body.priority : undefined,
      projectId: typeof body.projectId === "string" && body.projectId ? body.projectId : null,
      attachment,
    });
    return json(result, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
