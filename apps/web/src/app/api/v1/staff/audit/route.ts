import { assertPermission, assertStaff, listAuditLogs } from "@ava-otp/core";
import { handleError, json, queryInt } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "audit.view");
    const url = new URL(request.url);
    const logs = await listAuditLogs({
      action: url.searchParams.get("action") || undefined,
      userId: url.searchParams.get("userId") || undefined,
      limit: queryInt(url, "limit", 50, 200),
      offset: queryInt(url, "offset", 0, 100000),
    });
    return json({ logs });
  } catch (error) {
    return handleError(error);
  }
}
