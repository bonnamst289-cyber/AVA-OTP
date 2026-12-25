import {
  assertPermission,
  assertStaff,
  createOrPromoteStaff,
  listRoleDefinitions,
  listStaff,
  type RoleId,
} from "@ava-otp/core";
import { ApiError, assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "developers.view");
    const [staff, roles] = await Promise.all([listStaff(), Promise.resolve(listRoleDefinitions())]);
    return json({ staff, roles });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "developers.manage");
    const body = await readJson(request);
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const roleId = typeof body.roleId === "string" ? body.roleId.trim() : "";
    if (!phone || !name || !roleId) {
      throw new ApiError(400, "INVALID_INPUT", "Phone, name, and roleId are required.");
    }
    const created = await createOrPromoteStaff({
      phone,
      name,
      roleId: roleId as RoleId,
      actor: user,
    });
    return json({ staff: created }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
