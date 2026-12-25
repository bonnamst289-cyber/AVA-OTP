import {
  assertPermission,
  assertStaff,
  saveProviderConfig,
  setProviderStatus,
  testProvider,
} from "@ava-otp/core";
import { ApiError, assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function PATCH(request: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "providers.manage");
    const { key } = await params;
    const body = await readJson(request);
    if (body.action === "status") {
      const status = body.status === "active" ? "active" : body.status === "disabled" ? "disabled" : null;
      if (!status) throw new ApiError(400, "INVALID_STATUS", "Status must be active or disabled.");
      const result = await setProviderStatus(key, status, user);
      return json({ ok: true, result });
    }
    const values = typeof body.config === "object" && body.config !== null ? (body.config as Record<string, unknown>) : {};
    const result = await saveProviderConfig({
      providerKey: key,
      values,
      actor: user,
    });
    return json({ ok: true, result });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "providers.manage");
    const { key } = await params;
    const result = await testProvider(key, user);
    return json({ result });
  } catch (error) {
    return handleError(error);
  }
}
