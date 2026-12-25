import { assertPermission, assertStaff, setStaffStatus } from "@ava-otp/core";
import { ApiError, assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "developers.manage");
    const { id } = await params;
    const body = await readJson(request);
    const status = body.status === "suspended" ? "suspended" : body.status === "active" ? "active" : null;
    if (!status) throw new ApiError(400, "INVALID_STATUS", "Status must be active or suspended.");
    await setStaffStatus(user, id, status);
    return json({ ok: true, id, status });
  } catch (error) {
    return handleError(error);
  }
}
