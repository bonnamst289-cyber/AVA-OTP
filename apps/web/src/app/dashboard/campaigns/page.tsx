import { listCampaignAssets, listCampaigns, listEntitlements, listProjects } from "@ava-otp/core";
import { CampaignsManager } from "@/components/campaigns-manager";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bulk Calling Campaigns" };

export default async function CampaignsPage() {
  const user = await requireUser();
  const [campaignResult, assets, projects, entitlements] = await Promise.all([
    listCampaigns(user.id, { limit: 50 }),
    listCampaignAssets(user.id),
    listProjects(user.id),
    listEntitlements(user.id),
  ]);
  const bulk = entitlements.find((entry: any) => entry.serviceId === "bulk_calling");
  const minutesBalance = Number(bulk?.balance?.creditsRemaining ?? 0);
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-700">Bulk Calling</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Voice campaigns</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">Import consented contacts, attach an audio message, and launch automated calls. Calls respect quiet hours and only completed calls consume minutes.</p>
      </div>
      <CampaignsManager
        initialCampaigns={campaignResult.items.map((c: any) => ({ ...c, scheduledAt: c.scheduledAt ? new Date(c.scheduledAt).toISOString() : null }))}
        initialAssets={assets.map((a: any) => ({ id: a.id, fileName: a.file_name, mimeType: a.mime_type, sizeBytes: Number(a.size_bytes) }))}
        projects={projects.map((p: any) => ({ id: p.id, name: p.name }))}
        minutesBalance={minutesBalance}
      />
    </div>
  );
}
