import {
  assertPermission,
  assertStaff,
  getCatalog,
  updatePackage,
  updateService,
} from "@ava-otp/core";
import { ApiError, assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "packages.view");
    const services = await getCatalog({ includeInactive: true });
    return json({ services });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    const body = await readJson(request);
    if (body.kind === "service") {
      assertPermission(user, "services.manage");
      const serviceId = typeof body.serviceId === "string" ? body.serviceId : "";
      if (!serviceId) throw new ApiError(400, "INVALID_SERVICE", "serviceId is required.");
      await updateService(serviceId, (body.patch ?? {}) as Record<string, any>, user);
      return json({ ok: true });
    }
    if (body.kind === "package") {
      assertPermission(user, "packages.manage");
      const packageId = typeof body.packageId === "string" ? body.packageId : "";
      if (!packageId) throw new ApiError(400, "INVALID_PACKAGE", "packageId is required.");
      await updatePackage(packageId, (body.patch ?? {}) as Record<string, any>, user);
      return json({ ok: true });
    }
    throw new ApiError(400, "INVALID_KIND", "kind must be 'service' or 'package'.");
  } catch (error) {
    return handleError(error);
  }
}
