import { listProviderAccountsForAdmin, providerRuntimeModeInfo } from "@ava-otp/core";
import { hasAnyPermission, requireStaff } from "@/lib/session";
import { StaffProvidersClient } from "@/components/staff-providers-client";

export const dynamic = "force-dynamic";

export default async function StaffProvidersPage() {
  const user = await requireStaff(["providers.view"]);
  const providers = await listProviderAccountsForAdmin();
  const runtime = providerRuntimeModeInfo();
  return (
    <StaffProvidersClient
      initialProviders={providers}
      runtime={runtime}
      canManage={hasAnyPermission(user, ["providers.manage"])}
    />
  );
}
