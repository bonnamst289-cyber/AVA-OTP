import { adminOverview, adminSystemHealth, assertPermission, assertStaff } from "@ava-otp/core";
import { handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "admin.dashboard.view");
    const [overview, health] = await Promise.all([adminOverview(), adminSystemHealth()]);
    return json({ overview, health });
  } catch (error) {
    return handleError(error);
  }
}
