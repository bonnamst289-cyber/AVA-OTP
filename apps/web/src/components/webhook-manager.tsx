"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate, StatusBadge } from "@/lib/format";

const EVENT_OPTIONS = [
  "otp.sent",
  "otp.delivered",
  "otp.failed",
  "otp.verified",
  "call.completed",
  "call.failed",
  "campaign.completed",
  "payment.success",
  "subscription.activated",
  "subscription.expired",
  "chatbot.message",
  "support.ticket.created",
  "support.ticket.resolved",
  "webhook.test",
];

export function WebhookManager({
  endpoints,
  deliveries,
  projects,
}: {
  endpoints: Array<{ id: string; url: string; description: string | null; events: string[]; status: string; secretLastFour?: string; secret_last_four?: string; createdAt?: string; created_at?: string; lastSuccessAt?: string | null; last_success_at?: string | null }>;
  deliveries: Array<{ id: string; endpoint_id: string; event_type: string; status: string; attempts: number; response_status: number | null; last_error: string | null; created_at: string; url: string }>;
  projects: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState("");
  const [events, setEvents] = useState<string[]>(["otp.delivered", "otp.verified", "payment.success"]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ label: string; value: string } | null>(null);

  const toggleEvent = (event: string) => setEvents((current) => (current.includes(event) ? current.filter((e) => e !== event) : [...current, event]));

  async function run(id: string, action: () => Promise<void>) {
    setBusy(id);
    setError(null);
    try {
      await action();
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {secret && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-bold text-amber-900">Copy your signing secret now — it will not be shown again</p>
          <p className="mt-1 text-xs text-amber-800">{secret.label}</p>
          <code className="mt-2 block break-all rounded-lg bg-white px-3 py-2 font-mono text-sm ring-1 ring-amber-200">{secret.value}</code>
          <button type="button" className="btn-dark btn-sm mt-3" onClick={() => setSecret(null)}>I have saved it</button>
        </div>
      )}

      <form
        className="card space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          void run("create", async () => {
            const result = await apiFetch("/api/v1/webhooks", {
              method: "POST",
              body: { url, description: description || undefined, events, projectId: projectId || undefined },
            });
            setUrl("");
            setDescription("");
            setSecret({ label: `Signing secret for ${result.endpoint.url}`, value: result.secret });
          });
        }}
      >
        <div>
          <h2 className="text-base font-bold text-slate-900">Add webhook endpoint</h2>
          <p className="mt-1 text-xs text-slate-500">HTTPS only. Private, loopback and link-local addresses are rejected for your security.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="label" htmlFor="wh-url">Endpoint URL</label>
            <input id="wh-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} required placeholder="https://example.com/webhooks/ava" maxLength={1000} />
          </div>
          <div>
            <label className="label" htmlFor="wh-desc">Description (optional)</label>
            <input id="wh-desc" className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={255} placeholder="Production event listener" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="wh-project">Project scope (optional)</label>
          <select id="wh-project" className="input max-w-sm" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">All projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <span className="label">Events</span>
          <div className="flex flex-wrap gap-2">
            {EVENT_OPTIONS.map((event) => (
              <label key={event} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${events.includes(event) ? "border-teal-600 bg-teal-50 text-teal-800" : "border-slate-200 text-slate-600"}`}>
                <input type="checkbox" checked={events.includes(event)} onChange={() => toggleEvent(event)} />
                {event}
              </label>
            ))}
          </div>
        </div>
        <button type="submit" className="btn-primary" disabled={busy !== null || events.length === 0}>{busy === "create" ? "Creating…" : "Create endpoint"}</button>
      </form>

      <section className="card p-5">
        <h2 className="mb-4 text-base font-bold text-slate-900">Your endpoints</h2>
        <div className="space-y-3">
          {endpoints.map((endpoint) => (
            <div key={endpoint.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={endpoint.status} />
                    <code className="break-all text-xs text-slate-800">{endpoint.url}</code>
                  </div>
                  {endpoint.description && <p className="mt-1 text-sm text-slate-600">{endpoint.description}</p>}
                  <p className="mt-2 text-xs text-slate-500">Events: {endpoint.events.join(", ")}</p>
                  <p className="mt-1 text-xs text-slate-400">Secret ends with …{endpoint.secretLastFour ?? endpoint.secret_last_four ?? "••••"} · created {formatDate(endpoint.createdAt ?? endpoint.created_at)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy !== null}
                    onClick={() => run(`test-${endpoint.id}`, async () => {
                      await apiFetch(`/api/v1/webhooks/${endpoint.id}/test`, { method: "POST", body: {} });
                    })}
                  >
                    Send test
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy !== null}
                    onClick={() => {
                      if (!window.confirm("Rotate signing secret? Update your receiver before sending new events.")) return;
                      void run(`rotate-${endpoint.id}`, async () => {
                        const result = await apiFetch(`/api/v1/webhooks/${endpoint.id}/rotate`, { method: "POST", body: {} });
                        setSecret({ label: `New signing secret for ${endpoint.url}`, value: result.secret });
                      });
                    }}
                  >
                    Rotate secret
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy !== null}
                    onClick={() => run(`toggle-${endpoint.id}`, async () => {
                      await apiFetch(`/api/v1/webhooks/${endpoint.id}`, { method: "PATCH", body: { status: endpoint.status === "active" ? "disabled" : "active" } });
                    })}
                  >
                    {endpoint.status === "active" ? "Disable" : "Enable"}
                  </button>
                  <button
                    type="button"
                    className="btn-danger btn-sm"
                    disabled={busy !== null}
                    onClick={() => {
                      if (!window.confirm("Delete this webhook endpoint and stop all deliveries to it?")) return;
                      void run(`delete-${endpoint.id}`, async () => {
                        await apiFetch(`/api/v1/webhooks/${endpoint.id}`, { method: "DELETE" });
                      });
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
          {endpoints.length === 0 && <p className="py-4 text-sm text-slate-500">No webhook endpoints configured yet.</p>}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-base font-bold text-slate-900">Recent deliveries</h2>
        <div className="table-wrap">
          <table className="table-base">
            <thead><tr><th>Event</th><th>Endpoint</th><th>Status</th><th>Attempts</th><th>Response</th><th>Created</th></tr></thead>
            <tbody>
              {deliveries.map((delivery) => (
                <tr key={delivery.id}>
                  <td className="text-xs font-semibold">{delivery.event_type}</td>
                  <td className="max-w-[220px] truncate text-xs">{delivery.url}</td>
                  <td>
                    <StatusBadge status={delivery.status} />
                    {delivery.last_error && <p className="mt-1 max-w-[240px] truncate text-[11px] text-rose-600" title={delivery.last_error}>{delivery.last_error}</p>}
                  </td>
                  <td className="text-xs">{delivery.attempts}</td>
                  <td className="text-xs">{delivery.response_status ?? "—"}</td>
                  <td className="text-xs text-slate-500">{formatDate(delivery.created_at, true)}</td>
                </tr>
              ))}
              {deliveries.length === 0 && <tr><td colSpan={6} className="py-5 text-center text-slate-500">No webhook deliveries yet. Test endpoints after the worker is running.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
