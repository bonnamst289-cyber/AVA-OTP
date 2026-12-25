"use client";

import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate } from "@/lib/format";

export function StaffSettingsClient({
  initialServices,
  initialStats,
  initialJobs,
  initialLogs,
  canManageCatalog,
  canManageSystem,
}: {
  initialServices: any[];
  initialStats: any[];
  initialJobs: any[];
  initialLogs: any[];
  canManageCatalog: boolean;
  canManageSystem: boolean;
}) {
  const [services, setServices] = useState(initialServices);
  const [jobs, setJobs] = useState(initialJobs);
  const [stats, setStats] = useState(initialStats);
  const [logs] = useState(initialLogs);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, { price: string; credits: string }>>({});

  async function refreshCatalog() {
    const res = await apiFetch<{ services: any[] }>("/api/v1/staff/catalog");
    setServices(res.services);
  }

  async function refreshQueue() {
    const res = await apiFetch<{ stats: { byQueue?: Record<string, { pending: number; processing: number; dead: number }> }; jobs: any[] }>("/api/v1/staff/queue");
    const list = Object.entries(res.stats?.byQueue ?? {}).flatMap(([queue, counts]) => [
      ...(counts.pending > 0 ? [{ queue, status: "pending", count: counts.pending }] : []),
      ...(counts.processing > 0 ? [{ queue, status: "processing", count: counts.processing }] : []),
      ...(counts.dead > 0 ? [{ queue, status: "dead", count: counts.dead }] : []),
    ]);
    setStats(list);
    setJobs(res.jobs);
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">Platform Configuration</p>
        <h1 className="text-2xl font-extrabold tracking-tight text-white">Catalog (5 Services · 15 Tiers · 60 Options), Queue &amp; Audit</h1>
      </div>

      {error && <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div>}

      <section className="space-y-4">
        {services.map((svc) => (
          <div key={svc.id} className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-white">{svc.nameEn} <span className="text-xs font-normal text-slate-400">({svc.id})</span></h2>
                <p className="text-xs text-slate-400">{svc.taglineEn}</p>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${svc.status === "active" ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"}`}>
                {svc.status}
              </span>
            </div>

            <div className="mt-4 grid gap-3 lg:grid-cols-3">
              {svc.packages.map((pkg: any) => (
                <div key={pkg.id} className="rounded-xl border border-white/10 bg-[#12233a]/40 p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-white">{pkg.nameEn}</p>
                    <span className="text-[10px] uppercase text-teal-300">{pkg.tier}</span>
                  </div>
                  <div className="mt-3 space-y-2">
                    {pkg.durations.map((d: any) => {
                      const val = edits[d.id] ?? {
                        price: d.price === null ? "" : String(d.price),
                        credits: d.credits === null ? "" : String(d.credits),
                      };
                      return (
                        <div key={d.id} className="flex items-center gap-1.5 text-xs">
                          <span className="w-10 shrink-0 font-semibold text-slate-300">{d.durationMonths}m</span>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price"
                            disabled={!canManageCatalog}
                            className="w-full rounded border border-white/15 bg-[#071019] px-2 py-1 text-white"
                            value={val.price}
                            onChange={(e) => setEdits((p) => ({ ...p, [d.id]: { ...val, price: e.target.value } }))}
                          />
                          <input
                            type="number"
                            placeholder="Credits"
                            disabled={!canManageCatalog}
                            className="w-full rounded border border-white/15 bg-[#071019] px-2 py-1 text-white"
                            value={val.credits}
                            onChange={(e) => setEdits((p) => ({ ...p, [d.id]: { ...val, credits: e.target.value } }))}
                          />
                          {canManageCatalog && (
                            <button
                              type="button"
                              disabled={busy === d.id}
                              className="shrink-0 rounded bg-teal-500/20 px-2 py-1 text-[10px] font-bold text-teal-200 hover:bg-teal-500/30"
                              onClick={async () => {
                                setBusy(d.id);
                                setError(null);
                                setNotice(null);
                                try {
                                  await apiFetch("/api/v1/staff/catalog", {
                                    method: "PATCH",
                                    body: {
                                      kind: "package",
                                      packageId: pkg.id,
                                      patch: {
                                        durations: [
                                          {
                                            id: d.id,
                                            price: val.price === "" ? null : Number(val.price),
                                            credits: val.credits === "" ? null : Number(val.credits),
                                          },
                                        ],
                                      },
                                    },
                                  });
                                  await refreshCatalog();
                                  setNotice(`Updated ${svc.nameEn} ${pkg.tier} (${d.durationMonths}m).`);
                                } catch (err) {
                                  setError(errorMessage(err));
                                } finally {
                                  setBusy(null);
                                }
                              }}
                            >
                              Save
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white">Queue Monitor ({jobs.length} shown)</h2>
          {canManageSystem && (
            <button
              type="button"
              disabled={busy === "recover"}
              className="btn btn-sm bg-amber-400 text-[#071019] hover:bg-amber-300"
              onClick={async () => {
                setBusy("recover");
                try {
                  const res = await apiFetch<{ recovered: number }>("/api/v1/staff/queue", { method: "POST", body: { action: "recover" } });
                  await refreshQueue();
                  setNotice(`Recovered ${res.recovered} stale jobs.`);
                } catch (err) {
                  setError(errorMessage(err));
                } finally {
                  setBusy(null);
                }
              }}
            >
              Recover Stale Jobs
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {stats.map((s: any, i: number) => (
            <span key={i} className="rounded-full border border-white/10 bg-[#12233a] px-3 py-1 text-slate-200">
              {s.queue} · {s.status}: <strong>{s.count}</strong>
            </span>
          ))}
          {stats.length === 0 && <span className="text-xs text-slate-400">Queue is empty.</span>}
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
        <h2 className="text-base font-bold text-white">Recent Audit Logs ({logs.length})</h2>
        <div className="mt-3 max-h-[320px] overflow-y-auto text-xs">
          <table className="w-full min-w-[600px] text-left">
            <thead>
              <tr className="border-b border-white/10 uppercase text-slate-400">
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Entity</th>
                <th className="py-2 pr-3">Actor</th>
                <th className="py-2">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {logs.map((l: any) => (
                <tr key={l.id}>
                  <td className="py-2 pr-3 font-mono text-teal-300">{l.action}</td>
                  <td className="py-2 pr-3 text-slate-300">{l.entity_type} {l.entity_id || ""}</td>
                  <td className="py-2 pr-3 text-slate-400">{l.actor_role || "system"}</td>
                  <td className="py-2 text-slate-400">{formatDate(l.created_at, true)}</td>
                </tr>
              ))}
              {logs.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-slate-400">No audit entries yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
