import {
  assertPermission,
  assertStaff,
  listSettings,
  setSetting,
  writeAudit,
} from "@ava-otp/core";
import { ApiError, assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "system.view");
    const settings = await listSettings();
    return json({ settings });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "system.manage");
    const body = await readJson(request);
    const key = typeof body.key === "string" ? body.key.trim() : "";
    if (!key) throw new ApiError(400, "INVALID_KEY", "Setting key is required.");
    await setSetting(key, body.value, user.id, typeof body.description === "string" ? body.description : undefined);
    await writeAudit({ actor: user, action: "setting.updated", entityType: "system_setting", entityId: key });
    return json({ ok: true, key });
  } catch (error) {
    return handleError(error);
  }
}
