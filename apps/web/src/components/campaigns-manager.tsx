"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate, StatusBadge } from "@/lib/format";

interface Project {
  id: string;
  name: string;
}

interface Asset {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

interface Campaign {
  id: string;
  projectId: string | null;
  name: string;
  campaignType: string;
  assetId: string | null;
  assetFileName: string | null;
  status: string;
  scheduledAt: string | null;
  timezone: string;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  maxRetries: number;
  maxConcurrent: number;
  consentConfirmed: boolean;
  consentText: string | null;
  totalContacts: number;
  processedContacts: number;
  completedCalls: number;
  failedCalls: number;
  billableCalls: number;
  contactStats?: { pending: number; calling: number; completed: number; failed: number; suppressed: number; skipped: number; cancelled: number; total: number };
}

interface Contact {
  id: string;
  name: string | null;
  phone: string;
  status: string;
  attempts: number;
  lastError: string | null;
}

const CAMPAIGN_TYPES = ["promotional", "informational", "transactional", "reminder", "survey"];

function defaultForm(projects: Project[]) {
  return {
    name: "",
    projectId: projects[0]?.id ?? "",
    campaignType: "promotional",
    timezone: "Asia/Dhaka",
    quietHoursStart: "21:00",
    quietHoursEnd: "09:00",
    maxRetries: 2,
    maxConcurrent: 5,
    consentConfirmed: false,
    consentText: "",
    assetId: "",
    scheduledAt: "",
  };
}

export function CampaignsManager({
  initialCampaigns,
  initialAssets,
  projects,
  minutesBalance,
}: {
  initialCampaigns: Campaign[];
  initialAssets: Asset[];
  projects: Project[];
  minutesBalance: number;
}) {
  const router = useRouter();
  const [campaigns, setCampaigns] = useState(initialCampaigns);
  const [assets, setAssets] = useState(initialAssets);
  const [form, setForm] = useState(() => defaultForm(projects));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openContacts, setOpenContacts] = useState<string | null>(null);
  const [contacts, setContacts] = useState<Record<string, Contact[]>>({});
  const [contactTotal, setContactTotal] = useState<Record<string, number>>({});

  async function reload() {
    const data = await apiFetch<{ items: Campaign[] }>("/api/v1/campaigns?limit=50");
    setCampaigns(data.items);
    router.refresh();
  }

  async function run(id: string, action: () => Promise<string | void>) {
    setBusy(id);
    setError(null);
    setNotice(null);
    try {
      const message = await action();
      if (message) setNotice(message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function uploadAsset(file: File) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError("Audio files must be 8 MB or smaller.");
      return;
    }
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
      reader.onerror = () => reject(new Error("Could not read file."));
      reader.readAsDataURL(file);
    });
    const data = await apiFetch<{ asset: Asset }>("/api/v1/campaigns/assets", {
      method: "POST",
      body: { fileName: file.name, mimeType: file.type, data: base64 },
    });
    setAssets((prev) => [data.asset, ...prev]);
    setForm((prev) => ({ ...prev, assetId: data.asset.id }));
    return data.asset;
  }

  async function loadContacts(campaignId: string) {
    const data = await apiFetch<{ items: Contact[]; total: number }>(`/api/v1/campaigns/${campaignId}/contacts?limit=200`);
    setContacts((prev) => ({ ...prev, [campaignId]: data.items }));
    setContactTotal((prev) => ({ ...prev, [campaignId]: data.total }));
  }

  return (
    <div className="space-y-6">
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Create a calling campaign</h2>
            <p className="mt-1 text-xs text-slate-500">Bulk voice calling requires a configured voice provider and an active <strong>bulk_calling</strong> package. Current active minutes: <strong>{minutesBalance}</strong>.</p>
          </div>
        </div>
        <form
          className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run("create", async () => {
              await apiFetch("/api/v1/campaigns", {
                method: "POST",
                body: {
                  name: form.name,
                  projectId: form.projectId || null,
                  campaignType: form.campaignType,
                  timezone: form.timezone,
                  quietHoursStart: form.quietHoursStart || null,
                  quietHoursEnd: form.quietHoursEnd || null,
                  maxRetries: Number(form.maxRetries),
                  maxConcurrent: Number(form.maxConcurrent),
                  consentConfirmed: form.consentConfirmed,
                  consentText: form.consentText || null,
                  assetId: form.assetId || null,
                  scheduledAt: form.scheduledAt || null,
                },
              });
              setForm(defaultForm(projects));
              await reload();
              return "Draft campaign created. Import contacts, then launch when ready.";
            });
          }}
        >
          <div className="md:col-span-2">
            <label className="label" htmlFor="cp-name">Campaign name</label>
            <input id="cp-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} maxLength={160} placeholder="Eid offer follow-up" />
          </div>
          <div>
            <label className="label" htmlFor="cp-project">Project (optional)</label>
            <select id="cp-project" className="input" value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
              <option value="">No project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="cp-type">Campaign type</label>
            <select id="cp-type" className="input" value={form.campaignType} onChange={(e) => setForm({ ...form, campaignType: e.target.value })}>
              {CAMPAIGN_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="cp-asset">Audio asset</label>
            <select id="cp-asset" className="input" value={form.assetId} onChange={(e) => setForm({ ...form, assetId: e.target.value })}>
              <option value="">No audio selected</option>
              {assets.map((a) => <option key={a.id} value={a.id}>{a.fileName}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="cp-upload">Upload audio (≤ 8 MB)</label>
            <input
              id="cp-upload"
              type="file"
              accept=".mp3,.wav,.ogg,.m4a,.mp4,.aac,.webm,audio/*"
              className="input py-1.5"
              disabled={busy !== null}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                void run("upload", async () => {
                  await uploadAsset(file);
                  return `Uploaded ${file.name}.`;
                });
              }}
            />
          </div>
          <div>
            <label className="label" htmlFor="cp-tz">Timezone</label>
            <input id="cp-tz" className="input" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} placeholder="Asia/Dhaka" />
          </div>
          <div>
            <label className="label" htmlFor="cp-qs">Quiet hours start</label>
            <input id="cp-qs" type="time" className="input" value={form.quietHoursStart} onChange={(e) => setForm({ ...form, quietHoursStart: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="cp-qe">Quiet hours end</label>
            <input id="cp-qe" type="time" className="input" value={form.quietHoursEnd} onChange={(e) => setForm({ ...form, quietHoursEnd: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="cp-retries">Max retries (0–5)</label>
            <input id="cp-retries" type="number" min={0} max={5} className="input" value={form.maxRetries} onChange={(e) => setForm({ ...form, maxRetries: Number(e.target.value) })} />
          </div>
          <div>
            <label className="label" htmlFor="cp-conc">Max concurrent calls</label>
            <input id="cp-conc" type="number" min={1} max={50} className="input" value={form.maxConcurrent} onChange={(e) => setForm({ ...form, maxConcurrent: Number(e.target.value) })} />
          </div>
          <div>
            <label className="label" htmlFor="cp-sched">Schedule at (optional)</label>
            <input id="cp-sched" type="datetime-local" className="input" value={form.scheduledAt} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} />
          </div>
          <div className="md:col-span-2 lg:col-span-4">
            <label className="label" htmlFor="cp-consent">Consent statement shown to recipients</label>
            <textarea id="cp-consent" className="input min-h-[70px]" value={form.consentText} onChange={(e) => setForm({ ...form, consentText: e.target.value })} maxLength={500} placeholder="You agreed to receive promotional calls from our company when submitting your number." />
          </div>
          <label className="flex items-start gap-2 text-xs text-slate-600 md:col-span-2 lg:col-span-3">
            <input type="checkbox" className="mt-0.5" checked={form.consentConfirmed} onChange={(e) => setForm({ ...form, consentConfirmed: e.target.checked })} />
            <span>I confirm every imported contact gave prior express consent to receive automated voice calls, and I can provide proof on request.</span>
          </label>
          <div className="flex items-end">
            <button type="submit" className="btn-primary w-full" disabled={busy !== null}>{busy === "create" ? "Creating…" : "Create draft campaign"}</button>
          </div>
        </form>
      </section>

      <section className="space-y-4">
        {campaigns.map((campaign) => {
          const stats = campaign.contactStats;
          return (
            <article key={campaign.id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">{campaign.name}</h3>
                    <StatusBadge status={campaign.status} />
                    <span className="badge bg-slate-100 text-slate-600">{campaign.campaignType}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {campaign.timezone} · quiet {campaign.quietHoursStart?.slice(0, 5) || "—"}–{campaign.quietHoursEnd?.slice(0, 5) || "—"} · retries {campaign.maxRetries} · concurrency {campaign.maxConcurrent}
                    {campaign.assetFileName ? ` · audio: ${campaign.assetFileName}` : " · no audio"}
                    {campaign.scheduledAt ? ` · scheduled ${formatDate(campaign.scheduledAt, true)}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {campaign.status === "draft" && (
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={busy !== null}
                      onClick={() => {
                        if (!window.confirm("Launch this campaign and start calling contacts?")) return;
                        void run(`action-${campaign.id}`, async () => {
                          await apiFetch(`/api/v1/campaigns/${campaign.id}/action`, { method: "POST", body: { action: "launch" } });
                          await reload();
                          return "Campaign launched.";
                        });
                      }}
                    >
                      Launch
                    </button>
                  )}
                  {["running", "scheduled"].includes(campaign.status) && (
                    <button type="button" className="btn-ghost btn-sm" disabled={busy !== null} onClick={() => void run(`action-${campaign.id}`, async () => {
                      await apiFetch(`/api/v1/campaigns/${campaign.id}/action`, { method: "POST", body: { action: "pause" } });
                      await reload();
                      return "Campaign paused.";
                    })}>Pause</button>
                  )}
                  {campaign.status === "paused" && (
                    <button type="button" className="btn-ghost btn-sm" disabled={busy !== null} onClick={() => void run(`action-${campaign.id}`, async () => {
                      await apiFetch(`/api/v1/campaigns/${campaign.id}/action`, { method: "POST", body: { action: "resume" } });
                      await reload();
                      return "Campaign resumed.";
                    })}>Resume</button>
                  )}
                  {!["completed", "cancelled"].includes(campaign.status) && (
                    <button type="button" className="btn-danger btn-sm" disabled={busy !== null} onClick={() => {
                      if (!window.confirm("Cancel this campaign? Pending calls will not be placed.")) return;
                      void run(`action-${campaign.id}`, async () => {
                        await apiFetch(`/api/v1/campaigns/${campaign.id}/action`, { method: "POST", body: { action: "cancel" } });
                        await reload();
                        return "Campaign cancelled.";
                      });
                    }}>Cancel</button>
                  )}
                  {["draft", "cancelled"].includes(campaign.status) && (
                    <button type="button" className="btn-danger btn-sm" disabled={busy !== null} onClick={() => {
                      if (!window.confirm("Delete this campaign permanently?")) return;
                      void run(`delete-${campaign.id}`, async () => {
                        await apiFetch(`/api/v1/campaigns/${campaign.id}`, { method: "DELETE" });
                        await reload();
                        return "Campaign deleted.";
                      });
                    }}>Delete</button>
                  )}
                </div>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-3 text-center sm:grid-cols-6">
                {[
                  ["Contacts", campaign.totalContacts],
                  ["Pending", stats?.pending ?? 0],
                  ["Calling", stats?.calling ?? 0],
                  ["Completed", campaign.completedCalls],
                  ["Failed", campaign.failedCalls],
                  ["Suppressed", stats?.suppressed ?? 0],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg bg-slate-50 px-2 py-2">
                    <dt className="text-[10px] uppercase tracking-wide text-slate-400">{label}</dt>
                    <dd className="text-sm font-bold text-slate-800">{value}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-4 flex flex-wrap items-center gap-3">
                {campaign.status === "draft" && (
                  <label className={`btn-ghost btn-sm inline-flex cursor-pointer ${busy !== null ? "pointer-events-none opacity-60" : ""}`}>
                    Import contacts (CSV)
                    <input
                      type="file"
                      accept=".csv,text/csv,text/plain"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (!file) return;
                        if (file.size > 3 * 1024 * 1024) {
                          setNotice(null);
                          setError("CSV files must be 3 MB or smaller.");
                          return;
                        }
                        void run(`import-${campaign.id}`, async () => {
                          const text = await file.text();
                          const res = await apiFetch<{ result: { imported: number; duplicates: number; invalid: number; suppressed: number; revoked: number; totalContacts: number } }>(
                            `/api/v1/campaigns/${campaign.id}/contacts`,
                            { method: "POST", body: { csvText: text } },
                          );
                          await reload();
                          if (openContacts === campaign.id) await loadContacts(campaign.id);
                          const r = res.result;
                          return `Imported ${r.imported} contacts (${r.duplicates} duplicates, ${r.invalid} invalid, ${r.suppressed} suppressed, ${r.revoked} revoked). Total: ${r.totalContacts}.`;
                        });
                      }}
                    />
                  </label>
                )}
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => {
                    if (openContacts === campaign.id) {
                      setOpenContacts(null);
                      return;
                    }
                    setOpenContacts(campaign.id);
                    void run(`contacts-${campaign.id}`, async () => {
                      await loadContacts(campaign.id);
                    });
                  }}
                >
                  {openContacts === campaign.id ? "Hide contacts" : "View contacts"}
                </button>
              </div>

              {openContacts === campaign.id && (
                <div className="mt-3">
                  <p className="mb-2 text-xs text-slate-500">Showing {contacts[campaign.id]?.length ?? 0} of {contactTotal[campaign.id] ?? campaign.totalContacts} contacts.</p>
                  <div className="table-wrap max-h-72 overflow-y-auto">
                    <table className="table-base">
                      <thead><tr><th>Name</th><th>Phone</th><th>Status</th><th>Attempts</th><th>Last error</th><th></th></tr></thead>
                      <tbody>
                        {(contacts[campaign.id] ?? []).map((contact) => (
                          <tr key={contact.id}>
                            <td>{contact.name || "—"}</td>
                            <td>{contact.phone}</td>
                            <td><StatusBadge status={contact.status} /></td>
                            <td>{contact.attempts}</td>
                            <td className="max-w-[220px] truncate text-xs text-rose-600" title={contact.lastError ?? ""}>{contact.lastError || "—"}</td>
                            <td>
                              {campaign.status === "draft" && (
                                <button
                                  type="button"
                                  className="btn-danger btn-sm"
                                  disabled={busy !== null}
                                  onClick={() => void run(`contact-${contact.id}`, async () => {
                                    await apiFetch(`/api/v1/campaigns/${campaign.id}/contacts/${contact.id}`, { method: "DELETE" });
                                    await loadContacts(campaign.id);
                                    await reload();
                                  })}
                                >
                                  Remove
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                        {(contacts[campaign.id] ?? []).length === 0 && (
                          <tr><td colSpan={6} className="py-4 text-center text-slate-500">No contacts imported yet.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </article>
          );
        })}
        {campaigns.length === 0 && (
          <div className="card p-8 text-center text-sm text-slate-500">No campaigns yet. Create a draft above to get started.</div>
        )}
      </section>
    </div>
  );
}
