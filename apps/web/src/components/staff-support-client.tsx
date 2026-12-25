"use client";

import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate } from "@/lib/format";

export function StaffSupportClient({
  initialTickets,
  stats,
  canManage,
}: {
  initialTickets: any[];
  stats: any;
  canManage: boolean;
}) {
  const [tickets, setTickets] = useState(initialTickets);
  const [selected, setSelected] = useState<any | null>(null);
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const res = await apiFetch<{ rows: any[] }>("/api/v1/staff/support?limit=50");
    setTickets(res.rows);
  }

  async function openTicket(id: string) {
    setBusy(`open-${id}`);
    setError(null);
    try {
      const res = await apiFetch<{ detail: any }>(`/api/v1/staff/support/${id}`);
      setSelected(res.detail);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">Customer Support</p>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">Support Ticket Queue</h1>
        </div>
        <div className="flex gap-2 text-xs">
          <span className="rounded-full bg-white/10 px-3 py-1 text-slate-200">Open: {stats.open}</span>
          <span className="rounded-full bg-amber-500/20 px-3 py-1 text-amber-200">Escalated: {stats.escalated}</span>
          <span className="rounded-full bg-rose-500/20 px-3 py-1 text-rose-200">Unassigned: {stats.unassigned}</span>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}

      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <div className="max-h-[640px] space-y-2 overflow-y-auto rounded-2xl border border-white/10 bg-[#0b1725] p-3">
          {tickets.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => void openTicket(t.id)}
              className={`block w-full rounded-xl border p-3 text-left transition ${
                selected?.ticket?.id === t.id ? "border-teal-400/50 bg-teal-500/10" : "border-white/10 bg-[#12233a]/40 hover:bg-[#12233a]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-teal-300">{t.ticketNumber || t.ticket_number}</span>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-200">{t.priority}</span>
              </div>
              <p className="mt-1 truncate text-sm font-semibold text-white">{t.subject}</p>
              <p className="mt-1 text-[11px] text-slate-400">{t.status} · {formatDate(t.createdAt || t.created_at, true)}</p>
            </button>
          ))}
          {tickets.length === 0 && <p className="py-6 text-center text-xs text-slate-400">No support tickets yet.</p>}
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
          {!selected ? (
            <p className="text-sm text-slate-400">Select a ticket to inspect diagnostics, reply, or update status.</p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <p className="font-mono text-xs text-teal-300">{selected.ticket.ticketNumber || selected.ticket.ticket_number}</p>
                  <h2 className="text-lg font-bold text-white">{selected.ticket.subject}</h2>
                  <p className="text-xs text-slate-400">Status: {selected.ticket.status} · Priority: {selected.ticket.priority} · Category: {selected.ticket.category}</p>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <select
                      className="rounded-lg border border-white/15 bg-[#12233a] px-2.5 py-1.5 text-xs text-white"
                      value={selected.ticket.status}
                      onChange={async (e) => {
                        const status = e.target.value;
                        try {
                          await apiFetch(`/api/v1/staff/support/${selected.ticket.id}`, { method: "PATCH", body: { status } });
                          await openTicket(selected.ticket.id);
                          await refresh();
                        } catch (err) {
                          setError(errorMessage(err));
                        }
                      }}
                    >
                      {["open", "in_progress", "waiting_customer", "escalated", "resolved", "closed"].map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="max-h-[360px] space-y-2 overflow-y-auto">
                {(selected.messages ?? []).map((m: any) => (
                  <div
                    key={m.id}
                    className={`rounded-xl border p-3 text-xs ${
                      m.internal ? "border-amber-400/30 bg-amber-500/10 text-amber-100" : "border-white/10 bg-[#12233a]/60 text-slate-200"
                    }`}
                  >
                    <p className="mb-1 text-[10px] font-bold uppercase text-slate-400">
                      {m.senderRole || m.sender_role} {m.internal ? "· INTERNAL NOTE" : ""} · {formatDate(m.createdAt || m.created_at, true)}
                    </p>
                    <p className="whitespace-pre-wrap leading-5">{m.body}</p>
                  </div>
                ))}
              </div>

              {canManage && (
                <form
                  className="space-y-2 border-t border-white/10 pt-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!reply.trim()) return;
                    setBusy("reply");
                    setError(null);
                    try {
                      await apiFetch(`/api/v1/staff/support/${selected.ticket.id}`, { method: "POST", body: { body: reply, internal } });
                      setReply("");
                      await openTicket(selected.ticket.id);
                      await refresh();
                    } catch (err) {
                      setError(errorMessage(err));
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  <textarea
                    className="w-full rounded-xl border border-white/15 bg-[#12233a] p-3 text-sm text-white placeholder:text-slate-400"
                    rows={3}
                    placeholder="Write a reply or internal note…"
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                  />
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-xs text-slate-300">
                      <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                      Internal note (hidden from customer)
                    </label>
                    <button type="submit" disabled={busy === "reply"} className="btn btn-sm bg-teal-500 text-[#071019] hover:bg-teal-400">
                      {busy === "reply" ? "Sending…" : "Send"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
