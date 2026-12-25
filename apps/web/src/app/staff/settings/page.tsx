import { getCatalog, listAuditLogs, listJobs, queueStats } from "@ava-otp/core";
import { hasAnyPermission, requireStaff } from "@/lib/session";
import { StaffSettingsClient } from "@/components/staff-settings-client";

export const dynamic = "force-dynamic";

export default async function StaffSettingsPage() {
  const user = await requireStaff(["packages.view"]);
  const [services, stats, jobs, logsResult] = await Promise.all([
    getCatalog({ includeInactive: true }),
    queueStats(),
    listJobs({ limit: 50 }),
    listAuditLogs({ limit: 40 }).catch(() => ({ rows: [], total: 0, limit: 40, offset: 0 })),
  ]);
  const statList = Object.entries(stats.byQueue ?? {}).flatMap(([queue, counts]) => [
    ...(counts.pending > 0 ? [{ queue, status: "pending", count: counts.pending }] : []),
    ...(counts.processing > 0 ? [{ queue, status: "processing", count: counts.processing }] : []),
    ...(counts.dead > 0 ? [{ queue, status: "dead", count: counts.dead }] : []),
  ]);
  return (
    <StaffSettingsClient
      initialServices={services}
      initialStats={statList}
      initialJobs={jobs}
      initialLogs={logsResult.rows}
      canManageCatalog={hasAnyPermission(user, ["packages.manage"])}
      canManageSystem={hasAnyPermission(user, ["system.manage"])}
    />
  );
}
