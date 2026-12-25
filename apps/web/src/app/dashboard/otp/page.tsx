import { listEntitlements, listOtpRequests, listProjects } from "@ava-otp/core";
import { OtpLab } from "@/components/otp-lab";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "OTP Testing Lab" };

export default async function OtpPage() {
  const user = await requireUser();
  const [projects, entitlements, requests] = await Promise.all([
    listProjects(user.id),
    listEntitlements(user.id),
    listOtpRequests(user.id, { limit: 30 }),
  ]);
  const activeProjects = projects.filter((p: any) => p.status === "active").map((p: any) => ({ id: p.id, name: p.name }));
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-700">Messaging lab</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">OTP testing</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Send, resend and verify OTP requests across Email, SMS and Calling services. Production API calls use the same engine
          with your secret API keys.
        </p>
      </div>
      <OtpLab
        projects={activeProjects}
        entitlements={entitlements.map((e) => ({
          serviceId: e.serviceId,
          canUse: e.canUse,
          reason: e.reason,
          creditsRemaining: e.balance ? e.balance.creditsRemaining : null,
        }))}
        initialRequests={requests.items.map((item) => ({
          id: item.id,
          serviceId: item.serviceId,
          recipientMasked: item.recipientMasked,
          purpose: item.purpose,
          status: item.status,
          attempts: item.attempts,
          maxAttempts: item.maxAttempts,
          createdAt: item.createdAt instanceof Date ? item.createdAt.toISOString() : String(item.createdAt),
          verifiedAt: item.verifiedAt ? (item.verifiedAt instanceof Date ? item.verifiedAt.toISOString() : String(item.verifiedAt)) : null,
        }))}
      />
    </div>
  );
}
