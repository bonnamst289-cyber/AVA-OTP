import { assertPermission, assertStaff, listDevelopers } from "@ava-otp/core";
import { handleError, json, queryInt } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "developers.view");
    const url = new URL(request.url);
    const search = url.searchParams.get("search") || undefined;
    const status = url.searchParams.get("status") || undefined;
    const limit = queryInt(url, "limit", 50, 200);
    const offset = queryInt(url, "offset", 0, 100000);
    const result = await listDevelopers({ search, status, limit, offset });
    return json(result);
  } catch (error) {
    return handleError(error);
  }
}
