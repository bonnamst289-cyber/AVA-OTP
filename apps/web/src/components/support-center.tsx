"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate, StatusBadge, titleCase } from "@/lib/format";
import { fileToBase64 } from "@/lib/upload";

interface TicketRow {
  id: string;
  ticketNumber: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
}

interface TicketDetail {
  ticket: TicketRow & { aiSummary?: string | null; errorCode?: string | null; assignedToName?: string | null };
  messages: Array<{
    id: number;
    senderType: string;
    senderName?: string | null;
    body: string;
    isInternal?: boolean;
    hasAttachment?: boolean;
    attachment?: { name: string; mimeType: string; size: number } | null;
    createdAt: string;
  }>;
}

const CATEGORIES = ["technical", "billing", "otp_delivery", "campaign", "chatbot", "account", "other"];
const PRIORITIES = ["low", "normal", "high", "urgent"];

export function SupportCenter({
  initialTickets,
  projects,
  isStaff = false,
  canManage = false,
  staffMembers = [],
}: {
  initialTickets: TicketRow[];
  projects: Array<{ id: string; name: string }>;
  isStaff?: boolean;
  canManage?: boolean;
  staffMembers?: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState("technical");
  const [priority, setPriority] = useState("normal");
  const [projectId, setProjectId] = useState("");
  const [message, setMessage] = useState("");
  const [createFile, setCreateFile] = useState<File | null>(null);

  const [reply, setReply] = useState("");
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [internal, setInternal] = useState(false);
  const [patch, setPatch] = useState({ status: "", priority: "", assignedTo: "" });

  async function loadDetail(id: string) {
    setSelectedId(id);
    setDetail(null);
    setError(null);
    setNotice(null);
    setBusy(`detail-${id}`);
    try {
      const result = await apiFetch<TicketDetail>(`/api/v1/support/tickets/${id}`);
      setDetail(result);
      setPatch({
        status: result.ticket.status,
        priority: result.ticket.priority,
        assignedTo: "",
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function createTicket(event: React.FormEvent) {
    event.preventDefault();
    setBusy("create");
    setError(null);
    setNotice(null);
    try {
      let attachment = null;
      if (createFile) {
        if (createFile.size > 2 * 1024 * 1024) throw new Error("Attachment must be 2 MB or smaller.");
        attachment = { fileName: createFile.name, mimeType: createFile.type || "application/octet-stream", dataBase64: await fileToBase64(createFile) };
      }
      const result = await apiFetch("/api/v1/support/tickets", {
        method: "POST",
        body: { subject, message, category, priority, projectId: projectId || null, attachment },
      });
      setSubject("");
      setMessage("");
      setCreateFile(null);
      setPriority("normal");
      setNotice(`Ticket ${result.ticket.ticketNumber} created.`);
      router.refresh();
      await loadDetail(result.ticket.id);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function sendReply(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedId) return;
    setBusy("reply");
    setError(null);
    setNotice(null);
    try {
      let attachment = null;
      if (replyFile) {
        if (replyFile.size > 2 * 1024 * 1024) throw new Error("Attachment must be 2 MB or smaller.");
        attachment = { fileName: replyFile.name, mimeType: replyFile.type || "application/octet-stream", dataBase64: await fileToBase64(replyFile) };
      }
      await apiFetch(`/api/v1/support/tickets/${selectedId}/messages`, {
        method: "POST",
        body: { body: reply, internal: isStaff ? internal : false, attachment },
      });
      setReply("");
      setReplyFile(null);
      setInternal(false);
      setNotice("Message sent.");
      router.refresh();
      await loadDetail(selectedId);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function applyPatch(overrides?: Partial<typeof patch>) {
    if (!selectedId) return;
    const next = { ...patch, ...overrides };
    const payload: Record<string, unknown> = {};
    if (next.status && next.status !== detail?.ticket.status) payload.status = next.status;
    if (next.priority && next.priority !== detail?.ticket.priority) payload.priority = next.priority;
    if (next.assignedTo === "unassigned") payload.assignedTo = null;
    else if (next.assignedTo) payload.assignedTo = next.assignedTo;
    if (Object.keys(payload).length === 0) {
      setNotice("No changes to save.");
      return;
    }
    setBusy("patch");
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/support/tickets/${selectedId}`, { method: "PATCH", body: payload });
      setNotice("Ticket updated.");
      router.refresh();
      await loadDetail(selectedId);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_1.3fr]">
      <div className="space-y-5">
        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
        {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

        {!isStaff && (
          <form className="card space-y-4 p-5" onSubmit={createTicket}>
            <h2 className="text-base font-bold text-slate-900">Open a new ticket</h2>
            <div>
              <label className="label" htmlFor="t-subject">Subject</label>
              <input id="t-subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} required minLength={4} maxLength={200} placeholder="Briefly describe the issue" />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="label" htmlFor="t-category">Category</label>
                <select id="t-category" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="t-priority">Priority</label>
                <select id="t-priority" className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>
                  {PRIORITIES.filter((p) => p !== "urgent").map((p) => <option key={p} value={p}>{titleCase(p)}</option>)}
                </select>
                <p className="mt-1 text-[11px] text-slate-400">Urgent is reserved for staff escalation.</p>
              </div>
              <div>
                <label className="label" htmlFor="t-project">Project</label>
                <select id="t-project" className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  <option value="">None</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="t-message">Describe the issue</label>
              <textarea id="t-message" className="input min-h-28" value={message} onChange={(e) => setMessage(e.target.value)} required minLength={10} maxLength={5000} placeholder="Include error codes, request IDs and steps to reproduce." />
            </div>
            <div>
              <label className="label" htmlFor="t-file">Attachment (optional, max 2 MB: PNG, JPEG, WebP, PDF, TXT or ZIP)</label>
              <input id="t-file" type="file" className="input" accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.zip,image/png,image/jpeg,image/webp,application/pdf,text/plain,application/zip" onChange={(e) => setCreateFile(e.target.files?.[0] ?? null)} />
            </div>
            <button type="submit" className="btn-primary" disabled={busy !== null}>{busy === "create" ? "Creating ticket…" : "Submit ticket"}</button>
          </form>
        )}

        <div className="card p-5">
          <h2 className="mb-3 text-base font-bold text-slate-900">{isStaff ? "Tickets" : "Your tickets"}</h2>
          <div className="space-y-2">
            {initialTickets.map((ticket) => (
              <button
                key={ticket.id}
                type="button"
                onClick={() => void loadDetail(ticket.id)}
                className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${selectedId === ticket.id ? "border-teal-600 bg-teal-50/60" : "border-slate-200 hover:bg-slate-50"}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-slate-400">{ticket.ticketNumber}</span>
                  <StatusBadge status={ticket.status} />
                </div>
                <p className="mt-1 truncate text-sm font-semibold text-slate-900">{ticket.subject}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {titleCase(ticket.category)} · {titleCase(ticket.priority)} · updated {formatDate(ticket.updatedAt, true)}
                  {busy === `detail-${ticket.id}` ? " · loading…" : ""}
                </p>
              </button>
            ))}
            {initialTickets.length === 0 && <p className="py-4 text-sm text-slate-500">No tickets yet.</p>}
          </div>
        </div>
      </div>

      <div className="card min-h-[400px] p-5">
        {!detail ? (
          <div className="flex h-full items-center justify-center text-sm text-slate-500">
            {selectedId ? "Loading ticket…" : "Select a ticket to see the conversation."}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="border-b border-slate-100 pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-slate-400">{detail.ticket.ticketNumber}</span>
                <StatusBadge status={detail.ticket.status} />
                <span className="badge bg-slate-100 text-slate-600">{titleCase(detail.ticket.priority)}</span>
                <span className="badge bg-slate-100 text-slate-600">{titleCase(detail.ticket.category)}</span>
              </div>
              <h2 className="mt-2 text-lg font-bold text-slate-900">{detail.ticket.subject}</h2>
              {detail.ticket.aiSummary && (
                <p className="mt-2 rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-800">Triage summary: {detail.ticket.aiSummary}</p>
              )}
              {detail.ticket.assignedToName && <p className="mt-1 text-xs text-slate-500">Assigned to {detail.ticket.assignedToName}</p>}
            </div>

            <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
              {detail.messages.map((msg) => (
                <div key={msg.id} className={`rounded-xl px-4 py-3 text-sm ${msg.isInternal ? "border border-amber-200 bg-amber-50" : msg.senderType === "developer" ? "ml-6 bg-slate-100" : "border border-slate-200 bg-white"}`}>
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">{msg.senderName || titleCase(msg.senderType)}</span>
                    <span>{titleCase(msg.senderType)}</span>
                    {msg.isInternal && <span className="badge bg-amber-100 text-amber-800">Internal note</span>}
                    <span>{formatDate(msg.createdAt, true)}</span>
                  </div>
                  {msg.body && <p className="whitespace-pre-line leading-6 text-slate-700">{msg.body}</p>}
                  {msg.hasAttachment && msg.attachment && (
                    <a
                      href={`/api/v1/support/tickets/${detail.ticket.id}/attachments/${msg.id}`}
                      className="mt-2 inline-block text-xs font-semibold text-teal-700 underline"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Attachment: {msg.attachment.name} ({Math.ceil(msg.attachment.size / 1024)} KB)
                    </a>
                  )}
                </div>
              ))}
            </div>

            {isStaff && canManage && (
              <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
                <select className="input" value={patch.status} onChange={(e) => setPatch((p) => ({ ...p, status: e.target.value }))} aria-label="Ticket status">
                  {["open", "in_progress", "waiting_customer", "escalated", "resolved", "closed"].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                </select>
                <select className="input" value={patch.priority} onChange={(e) => setPatch((p) => ({ ...p, priority: e.target.value }))} aria-label="Ticket priority">
                  {PRIORITIES.map((p) => <option key={p} value={p}>{titleCase(p)}</option>)}
                </select>
                <select className="input" value={patch.assignedTo} onChange={(e) => setPatch((p) => ({ ...p, assignedTo: e.target.value }))} aria-label="Assign ticket">
                  <option value="">Keep assignee</option>
                  <option value="unassigned">Unassign</option>
                  {staffMembers.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
                </select>
                <div className="sm:col-span-3">
                  <button type="button" className="btn-dark btn-sm" disabled={busy !== null} onClick={() => void applyPatch()}>{busy === "patch" ? "Saving…" : "Save ticket changes"}</button>
                </div>
              </div>
            )}

            {(!["closed"].includes(detail.ticket.status) || isStaff) && (
              <form className="space-y-3 border-t border-slate-100 pt-4" onSubmit={sendReply}>
                <label className="label" htmlFor="reply-box">{isStaff && internal ? "Internal note" : "Reply"}</label>
                <textarea id="reply-box" className="input min-h-24" value={reply} onChange={(e) => setReply(e.target.value)} required={!replyFile} maxLength={5000} placeholder={isStaff ? "Type a reply or internal note…" : "Type your reply…"} />
                <div className="flex flex-wrap items-center gap-3">
                  <input type="file" className="text-xs" accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.zip,image/png,image/jpeg,image/webp,application/pdf,text/plain,application/zip" onChange={(e) => setReplyFile(e.target.files?.[0] ?? null)} />
                  {isStaff && (
                    <label className="flex items-center gap-1.5 text-xs text-slate-600">
                      <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note
                    </label>
                  )}
                  <button type="submit" className="btn-primary btn-sm ml-auto" disabled={busy !== null}>{busy === "reply" ? "Sending…" : "Send"}</button>
                </div>
                <p className="text-[11px] text-slate-400">Attachments up to 2 MB. Never upload passwords, full card numbers or API secret keys.</p>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
