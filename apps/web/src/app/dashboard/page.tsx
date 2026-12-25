import Link from "next/link";
import { Bell, CreditCard, FolderKanban, LifeBuoy, PlusCircle, Send, Wallet } from "lucide-react";
import {
  listEntitlements,
  listNotifications,
  listOtpRequests,
  listPaymentsForUser,
  listProjects,
  listSupportTickets,
  getOwnProfile,
} from "@ava-otp/core";
import { requireUser } from "@/lib/session";
import { compactUuid, formatDate, formatMoney, formatNumber, StatusBadge, titleCase } from "@/lib/format";
import { LogoutButton } from "@/components/dashboard-nav";

const SERVICE_LABELS: Record<string, string> = {
  email_otp: "Email OTP",
  sms_otp: "SMS OTP",
  calling_otp: "Calling OTP",
  bulk_calling: "Bulk Calling",
  ai_chatbot: "AI Chatbot",
};

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireUser();
  const [entitlements, projects, otpPage, payments, notifications, tickets, profile] = await Promise.all([
    listEntitlements(user.id),
    listProjects(user.id),
    listOtpRequests(user.id, { limit: 6 }),
    listPaymentsForUser(user.id, 5),
    listNotifications(user.id, 8),
    listSupportTickets(user, { limit: 5 }),
    getOwnProfile(user.id),
  ]);

  const usedCredits = entitlements.reduce((sum, e) => sum + (e.balance?.creditsUsed ?? 0), 0);
  const activeSubs = entitlements.filter((e) => e.subscribed).length;
  const totalRemaining = entitlements.reduce((sum, e) => sum + (e.balance?.creditsRemaining ?? 0), 0);
  const openTickets = tickets.rows.filter((t) => !["closed", "resolved"].includes(String(t.status)));

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-medium text-teal-700">Developer dashboard</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Welcome back, {user.name.split(" ")[0]}</h1>
          <p className="mt-1 text-sm text-slate-500">Manage your projects, messaging services and package subscriptions.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/projects" className="btn-primary"><PlusCircle className="h-4 w-4" /> New project</Link>
          <Link href="/dashboard/otp" className="btn-ghost"><Send className="h-4 w-4" /> Test OTP</Link>
        </div>
      </div>

      {!profile.email && (
        <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center">
          <span>Add an email address in Account settings before purchasing a package — the payment gateway requires it.</span>
          <Link href="/dashboard/account" className="btn-dark btn-sm shrink-0">Add email</Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Credits remaining", value: formatNumber(totalRemaining), hint: `${formatNumber(usedCredits)} credits used so far`, icon: Wallet, tone: "bg-teal-50 text-teal-700" },
          { label: "Active subscriptions", value: String(activeSubs), hint: `${entitlements.length} services available`, icon: CreditCard, tone: "bg-sky-50 text-sky-700" },
          { label: "Projects", value: String(projects.length), hint: "Active and archived projects", icon: FolderKanban, tone: "bg-violet-50 text-violet-700" },
          { label: "Open tickets", value: String(openTickets.length), hint: `${tickets.total} total support tickets`, icon: LifeBuoy, tone: "bg-amber-50 text-amber-700" },
        ].map((item) => (
          <div key={item.label} className="card p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{item.label}</p>
              <span className={`grid h-9 w-9 place-items-center rounded-lg ${item.tone}`}><item.icon className="h-4 w-4" /></span>
            </div>
            <p className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">{item.value}</p>
            <p className="mt-1 text-xs text-slate-500">{item.hint}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <section className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Service balances</h2>
            <Link href="/dashboard/billing" className="text-sm font-semibold text-teal-700 hover:underline">Buy or renew →</Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {entitlements.map((entitlement) => {
              const total = (entitlement.balance?.creditsRemaining ?? 0) + (entitlement.balance?.creditsReserved ?? 0) + (entitlement.balance?.creditsUsed ?? 0);
              const pct = total > 0 ? Math.min(100, Math.round(((entitlement.balance?.creditsUsed ?? 0) / total) * 100)) : 0;
              return (
                <div key={entitlement.serviceId} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-slate-900">{SERVICE_LABELS[entitlement.serviceId] ?? titleCase(entitlement.serviceId)}</p>
                    <StatusBadge status={entitlement.canUse ? "active" : entitlement.subscribed ? "past_due" : "not subscribed"} />
                  </div>
                  {entitlement.balance ? (
                    <>
                      <p className="mt-2 text-2xl font-bold text-slate-900">{formatNumber(entitlement.balance.creditsRemaining)} <span className="text-xs font-medium text-slate-500">credits left</span></p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-teal-600" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        Reserved {formatNumber(entitlement.balance.creditsReserved)} · Used {formatNumber(entitlement.balance.creditsUsed)}
                        {entitlement.balance.expiresAt ? ` · Expires ${formatDate(entitlement.balance.expiresAt)}` : ""}
                      </p>
                    </>
                  ) : (
                    <p className="mt-2 text-sm text-slate-500">No package purchased for this service yet.</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><Bell className="h-4 w-4 text-teal-700" /> Notifications</h2>
            <Link href="/dashboard/account#notifications" className="text-sm font-semibold text-teal-700 hover:underline">View all</Link>
          </div>
          {notifications.rows.length === 0 ? (
            <p className="text-sm text-slate-500">No notifications yet. Activity updates and support replies will appear here.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {notifications.rows.map((n) => (
                <li key={n.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <p className={`text-sm ${n.read_at ? "text-slate-600" : "font-semibold text-slate-900"}`}>{n.title}</p>
                    {!n.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-teal-600" />}
                  </div>
                  {n.body && <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-500">{n.body}</p>}
                  <p className="mt-1 text-[11px] text-slate-400">{formatDate(n.created_at, true)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Recent OTP requests</h2>
            <Link href="/dashboard/otp" className="text-sm font-semibold text-teal-700 hover:underline">Open OTP lab →</Link>
          </div>
          <div className="table-wrap">
            <table className="table-base">
              <thead><tr><th>Request</th><th>Service</th><th>Recipient</th><th>Status</th><th>Created</th></tr></thead>
              <tbody>
                {otpPage.items.map((item) => (
                  <tr key={item.id}>
                    <td className="font-mono text-xs">{compactUuid(item.id)}</td>
                    <td>{SERVICE_LABELS[item.serviceId] ?? item.serviceId}</td>
                    <td>{item.recipientMasked}</td>
                    <td><StatusBadge status={item.status} /></td>
                    <td className="text-xs text-slate-500">{formatDate(item.createdAt, true)}</td>
                  </tr>
                ))}
                {otpPage.items.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-slate-500">No OTP requests yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Recent payments</h2>
            <Link href="/dashboard/billing" className="text-sm font-semibold text-teal-700 hover:underline">Billing →</Link>
          </div>
          <div className="table-wrap">
            <table className="table-base">
              <thead><tr><th>Service</th><th>Package</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                {payments.map((payment: any) => (
                  <tr key={payment.id}>
                    <td>{payment.service_name ?? SERVICE_LABELS[payment.service_id] ?? payment.service_id}</td>
                    <td>{payment.package_name ?? "—"} <span className="text-xs text-slate-500">{payment.duration_months ? `· ${payment.duration_months} mo` : ""}</span></td>
                    <td>{formatMoney(payment.amount, payment.currency ?? "BDT")}</td>
                    <td><StatusBadge status={payment.status} /></td>
                    <td className="text-xs text-slate-500">{formatDate(payment.created_at)}</td>
                  </tr>
                ))}
                {payments.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-slate-500">No payments yet. Choose a package to get started.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600">
        <span>Signed in as <strong className="text-slate-900">{user.phone ?? user.email ?? user.name}</strong></span>
        <div className="flex gap-2">
          <Link href="/dashboard/support" className="btn-ghost btn-sm">Get support</Link>
          <LogoutButton className="btn-dark btn-sm" />
        </div>
      </div>
    </div>
  );
}
