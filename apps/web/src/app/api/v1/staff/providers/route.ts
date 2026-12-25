import {
  assertPermission,
  assertStaff,
  listProviderAccountsForAdmin,
  listProviderEvents,
  providerRuntimeModeInfo,
} from "@ava-otp/core";
import { handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "providers.view");
    const [providers, events] = await Promise.all([listProviderAccountsForAdmin(), listProviderEvents(40)]);
    const runtime = providerRuntimeModeInfo();
    return json({ providers, runtime, events });
  } catch (error) {
    return handleError(error);
  }
}
