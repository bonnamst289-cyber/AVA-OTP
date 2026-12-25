import { listDevelopers, listRoleDefinitions, listStaff } from "@ava-otp/core";
import { hasAnyPermission, requireStaff } from "@/lib/session";
import { StaffUsersClient } from "@/components/staff-users-client";

export const dynamic = "force-dynamic";

export default async function StaffUsersPage() {
  const user = await requireStaff(["developers.view"]);
  const [devs, staff] = await Promise.all([listDevelopers({ limit: 50 }), listStaff()]);
  const roles = listRoleDefinitions();
  return (
    <StaffUsersClient
      initialDevelopers={devs.rows}
      initialStaff={staff}
      roles={roles}
      canManage={hasAnyPermission(user, ["developers.manage"])}
    />
  );
}
