import { getSupportStats, listSupportTickets } from "@ava-otp/core";
import { hasAnyPermission, requireStaff } from "@/lib/session";
import { StaffSupportClient } from "@/components/staff-support-client";

export const dynamic = "force-dynamic";

export default async function StaffSupportPage() {
  const user = await requireStaff(["support.view"]);
  const [tickets, stats] = await Promise.all([listSupportTickets(user, { limit: 50 }), getSupportStats()]);
  return (
    <StaffSupportClient
      initialTickets={tickets.rows}
      stats={stats}
      canManage={hasAnyPermission(user, ["support.manage"])}
    />
  );
}
