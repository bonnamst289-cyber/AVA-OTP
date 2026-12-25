import {
  assertPermission,
  assertStaff,
  getSupportStats,
  listSupportTickets,
} from "@ava-otp/core";
import { handleError, json, queryInt } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "support.view");
    const url = new URL(request.url);
    const [tickets, stats] = await Promise.all([
      listSupportTickets(user, {
        status: url.searchParams.get("status") || undefined,
        priority: url.searchParams.get("priority") || undefined,
        category: url.searchParams.get("category") || undefined,
        search: url.searchParams.get("search") || undefined,
        limit: queryInt(url, "limit", 50, 200),
        offset: queryInt(url, "offset", 0, 100000),
      }),
      getSupportStats(),
    ]);
    return json({ ...tickets, stats });
  } catch (error) {
    return handleError(error);
  }
}
