import Link from "next/link";
import { adminOverview, adminSystemHealth, providerRuntimeModeInfo } from "@ava-otp/core";
import { requireStaff } from "@/lib/session";
import { formatMoney, formatNumber } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function StaffOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  await requireStaff();
  const sp = await searchParams;
  const [overview, health] = await Promise.all([adminOverview(), adminSystemHealth()]);
  const runtime = providerRuntimeModeInfo();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">Control Center</p>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">Platform Overview</h1>
        </div>
        <div className="flex gap-2">
          <Link href="/staff/settings" className="btn btn-sm border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10">
            Manage Packages
          </Link>
          <Link href="/staff/providers" className="btn btn-sm bg-teal-500 text-[#071019] hover:bg-teal-400">
            Provider Health
          </Link>
        </div>
      </div>

      {sp.denied && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Your role does not have permission to open that section.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total Developers" value={formatNumber(overview.totals.developers)} sub={`${formatNumber(overview.totals.staff)} staff accounts`} />
        <StatCard label="Active Subscriptions" value={formatNumber(overview.totals.activeSubscriptions)} sub="Across 5 independent services" />
        <StatCard label="Revenue This Month" value={formatMoney(overview.totals.revenueThisMonth, overview.totals.currency)} sub={`${formatNumber(overview.totals.pendingPayments)} pending payments`} />
        <StatCard label="Total Revenue" value={formatMoney(overview.totals.revenueTotal, overview.totals.currency)} sub={`${formatNumber(overview.totals.openTickets)} open tickets`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
          <h2 className="text-base font-bold text-white">Provider Runtime Modes</h2>
          <p className="mt-1 text-xs text-slate-400">Active transport modes from environment and encrypted configuration.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {Object.entries(runtime).map(([key, value]) => (
              <div key={key} className="flex items-center justify-between rounded-xl border border-white/10 bg-[#12233a]/60 px-3 py-2 text-xs">
                <span className="font-semibold uppercase text-slate-300">{key}</span>
                <span className={`rounded-full px-2 py-0.5 font-semibold ${String(value) === "mock" ? "bg-amber-500/20 text-amber-300" : "bg-emerald-500/20 text-emerald-300"}`}>
                  {String(value)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
          <h2 className="text-base font-bold text-white">Queue &amp; System Health</h2>
          <p className="mt-1 text-xs text-slate-400">Database status, pending jobs, and dead-letter queue alerts.</p>
          <div className="mt-4 space-y-2 text-sm">
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#12233a]/60 px-3 py-2">
              <span className="text-slate-300">Database</span>
              <span className={`text-xs font-bold ${health.database.ok ? "text-emerald-300" : "text-rose-300"}`}>
                {health.database.ok ? `Connected (${health.database.latencyMs}ms)` : "Degraded"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#12233a]/60 px-3 py-2">
              <span className="text-slate-300">Escalated Support Tickets</span>
              <span className="font-bold text-white">{formatNumber(overview.totals.escalatedTickets)}</span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#12233a]/60 px-3 py-2">
              <span className="text-slate-300">Pending / Processing Jobs</span>
              <span className="font-bold text-white">{formatNumber(health.counts.pendingJobs)} / {formatNumber(health.counts.processingJobs)}</span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#12233a]/60 px-3 py-2">
              <span className="text-slate-300">Dead Queue Jobs</span>
              <span className={`font-bold ${health.counts.deadJobs > 0 ? "text-rose-300" : "text-emerald-300"}`}>
                {formatNumber(health.counts.deadJobs)}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <QuickLink href="/staff/users" title="Developers & Staff" desc="Search, suspend, or promote accounts" />
        <QuickLink href="/staff/support" title="Support Queue" desc="Triage tickets, reply, and add notes" />
        <QuickLink href="/staff/finance" title="Finance & CSV Export" desc="Invoices, refunds, expenses, profit" />
        <QuickLink href="/staff/content" title="Site & Content" desc="FAQs, announcements, contact inbox" />
      </div>
    </div>
  );
}

function StatCard({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-2 text-2xl font-extrabold text-white">{value}</p>
      <p className="mt-1 text-xs text-teal-300">{sub}</p>
    </div>
  );
}

function QuickLink({ href, title, desc }: { href: string; title: string; desc: string }) {
  return (
    <Link href={href} className="rounded-2xl border border-white/10 bg-[#0b1725] p-4 transition hover:border-teal-400/40 hover:bg-[#12233a]">
      <p className="text-sm font-bold text-white">{title}</p>
      <p className="mt-1 text-xs text-slate-400">{desc}</p>
    </Link>
  );
}
