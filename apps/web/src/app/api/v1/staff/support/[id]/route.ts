import {
  addSupportMessage,
  assertPermission,
  assertStaff,
  getSupportTicketDetail,
  updateSupportTicket,
} from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "support.view");
    const { id } = await params;
    const detail = await getSupportTicketDetail(user, id);
    return json({ detail });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "support.manage");
    const { id } = await params;
    const body = await readJson(request);
    const ticket = await updateSupportTicket(user, id, {
      status: typeof body.status === "string" ? body.status : undefined,
      priority: typeof body.priority === "string" ? body.priority : undefined,
      category: typeof body.category === "string" ? body.category : undefined,
      assignedTo: body.assignedTo === null ? null : typeof body.assignedTo === "string" ? body.assignedTo : undefined,
    });
    return json({ ticket });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "support.manage");
    const { id } = await params;
    const body = await readJson(request);
    const result = await addSupportMessage(user, id, {
      body: typeof body.body === "string" ? body.body : "",
      internal: body.internal === true,
    });
    return json(result, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
