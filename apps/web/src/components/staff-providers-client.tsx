"use client";

import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";

export function StaffProvidersClient({
  initialProviders,
  runtime,
  canManage,
}: {
  initialProviders: any[];
  runtime: Record<string, any>;
  canManage: boolean;
}) {
  const [providers, setProviders] = useState(initialProviders);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});

  async function refresh() {
    const res = await apiFetch<{ providers: any[] }>("/api/v1/staff/providers");
    setProviders(res.providers);
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">Integrations</p>
        <h1 className="text-2xl font-extrabold tracking-tight text-white">Provider Accounts &amp; Health</h1>
        <p className="mt-1 text-xs text-slate-400">
          Secrets are encrypted at rest and never returned in plaintext. Blank secret fields keep the previously saved value.
        </p>
      </div>

      {error && <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {Object.entries(runtime).map(([k, v]) => (
          <div key={k} className="rounded-xl border border-white/10 bg-[#0b1725] p-3 text-xs">
            <p className="font-semibold uppercase text-slate-400">{k}</p>
            <p className={`mt-1 font-bold ${String(v) === "mock" ? "text-amber-300" : "text-emerald-300"}`}>{String(v)}</p>
          </div>
        ))}
      </div>

      <div className="space-y-4">
        {providers.map((p) => {
          const key = p.providerKey || p.key;
          const draft = drafts[key] ?? {};
          return (
            <div key={key} className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-white">{p.name || p.label || key}</h2>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-300">{p.type}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${p.status === "active" ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-500/20 text-slate-300"}`}>
                      {p.status}
                    </span>
                    {p.blocked && <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-300">Docs/Creds Required</span>}
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{p.description || key}</p>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy !== null}
                      className="btn btn-sm border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
                      onClick={async () => {
                        setBusy(`status-${key}`);
                        setError(null);
                        setNotice(null);
                        try {
                          const next = p.status === "active" ? "disabled" : "active";
                          await apiFetch(`/api/v1/staff/providers/${key}`, { method: "PATCH", body: { action: "status", status: next } });
                          await refresh();
                          setNotice(`${key} set to ${next}.`);
                        } catch (err) {
                          setError(errorMessage(err));
                        } finally {
                          setBusy(null);
                        }
                      }}
                    >
                      {p.status === "active" ? "Disable" : "Enable"}
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      className="btn btn-sm bg-teal-500 text-[#071019] hover:bg-teal-400"
                      onClick={async () => {
                        setBusy(`test-${key}`);
                        setError(null);
                        setNotice(null);
                        try {
                          const res = await apiFetch<{ result: any }>(`/api/v1/staff/providers/${key}`, { method: "POST", body: {} });
                          setNotice(`${key} test: ${res.result?.ok ? "OK" : "Failed"} — ${res.result?.message || ""}`);
                        } catch (err) {
                          setError(errorMessage(err));
                        } finally {
                          setBusy(null);
                        }
                      }}
                    >
                      Test
                    </button>
                  </div>
                )}
              </div>

              {canManage && Array.isArray(p.fields) && p.fields.length > 0 && (
                <form
                  className="mt-4 grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2 lg:grid-cols-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBusy(`save-${key}`);
                    setError(null);
                    setNotice(null);
                    try {
                      await apiFetch(`/api/v1/staff/providers/${key}`, { method: "PATCH", body: { config: draft } });
                      setDrafts((prev) => ({ ...prev, [key]: {} }));
                      await refresh();
                      setNotice(`${key} configuration saved.`);
                    } catch (err) {
                      setError(errorMessage(err));
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {p.fields.map((f: any) => (
                    <div key={f.key}>
                      <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-400">
                        {f.label} {f.secret && p.hasSecret?.[f.key] ? "(saved)" : ""}
                      </label>
                      <input
                        type={f.secret ? "password" : "text"}
                        placeholder={f.secret ? "Leave blank to keep existing" : f.placeholder || ""}
                        className="w-full rounded-lg border border-white/15 bg-[#12233a] px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
                        value={draft[f.key] ?? ""}
                        onChange={(e) => setDrafts((prev) => ({ ...prev, [key]: { ...(prev[key] ?? {}), [f.key]: e.target.value } }))}
                      />
                    </div>
                  ))}
                  <div className="flex items-end">
                    <button type="submit" disabled={busy === `save-${key}`} className="btn btn-sm border border-teal-400/40 bg-teal-500/20 text-teal-200 hover:bg-teal-500/30">
                      Save Config
                    </button>
                  </div>
                </form>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
