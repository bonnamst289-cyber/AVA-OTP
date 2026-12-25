"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate, StatusBadge } from "@/lib/format";

interface ConversationRow {
  id: string;
  visitorId: string;
  status: string;
  language: string;
  pageUrl: string | null;
  messageCount: number;
  lastMessageAt: string | null;
  createdAt: string;
  lastMessage: string | null;
}

interface MessageRow {
  id: number | string;
  role: string;
  content: string;
  provider?: string | null;
  model?: string | null;
  createdAt?: string;
}

export function ChatbotConversationsPanel({ chatbotId }: { chatbotId: string }) {
  const [status, setStatus] = useState("");
  const [items, setItems] = useState<ConversationRow[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ conversation: any; messages: MessageRow[] } | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ limit: "50" });
    if (status) params.set("status", status);
    const data = await apiFetch<{ items: ConversationRow[]; total: number }>(`/api/v1/chatbots/${chatbotId}/conversations?${params.toString()}`);
    setItems(data.items);
    setTotal(data.total);
  }, [chatbotId, status]);

  const loadDetail = useCallback(async (conversationId: string) => {
    const data = await apiFetch<{ detail: { conversation: any; messages: MessageRow[] } }>(`/api/v1/chatbots/${chatbotId}/conversations/${conversationId}`);
    setDetail(data.detail);
  }, [chatbotId]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ limit: "50" });
    if (status) params.set("status", status);
    apiFetch<{ items: ConversationRow[]; total: number }>(`/api/v1/chatbots/${chatbotId}/conversations?${params.toString()}`)
      .then((data) => {
        if (!active) return;
        setSelected(null);
        setDetail(null);
        setItems(data.items);
        setTotal(data.total);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [chatbotId, status]);

  async function run(id: string, action: () => Promise<void>) {
    setBusy(id);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">{total} conversations</p>
        <select className="input max-w-[200px] py-1.5 text-xs" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="open">Open (AI)</option>
          <option value="handed_over">Handed over to human</option>
          <option value="closed">Closed</option>
        </select>
      </div>

      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <div className="max-h-[520px] space-y-2 overflow-y-auto">
          {items.map((conv) => (
            <button
              key={conv.id}
              type="button"
              onClick={() => void run(`open-${conv.id}`, async () => {
                setSelected(conv.id);
                await loadDetail(conv.id);
              })}
              className={`block w-full rounded-xl border p-3 text-left transition ${selected === conv.id ? "border-teal-400 bg-teal-50/50" : "border-slate-200 hover:border-slate-300"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-slate-800">Visitor {conv.visitorId}</span>
                <StatusBadge status={conv.status} />
              </div>
              <p className="mt-1 line-clamp-2 text-xs text-slate-500">{conv.lastMessage || "No messages yet."}</p>
              <p className="mt-1 text-[10px] text-slate-400">{conv.messageCount} messages · {formatDate(conv.lastMessageAt ?? conv.createdAt, true)}</p>
            </button>
          ))}
          {items.length === 0 && <p className="text-xs text-slate-500">No conversations found.</p>}
        </div>

        <div className="min-h-[300px] rounded-xl border border-slate-200 p-4">
          {!detail && <p className="text-sm text-slate-500">Select a conversation to view messages and reply as a human agent.</p>}
          {detail && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <p className="text-sm font-bold text-slate-900">Visitor {detail.conversation.visitorId}</p>
                  <p className="text-[11px] text-slate-400">
                    {detail.conversation.status} · {detail.conversation.language} · {detail.conversation.pageUrl || "no page URL"}
                  </p>
                </div>
                <div className="flex gap-2">
                  {detail.conversation.status === "closed" ? (
                    <button type="button" className="btn-ghost btn-sm" disabled={busy !== null} onClick={() => void run("status", async () => {
                      await apiFetch(`/api/v1/chatbots/${chatbotId}/conversations/${selected}`, { method: "PATCH", body: { status: "open" } });
                      await loadDetail(selected!);
                      await load();
                    })}>Reopen</button>
                  ) : (
                    <button type="button" className="btn-ghost btn-sm" disabled={busy !== null} onClick={() => void run("status", async () => {
                      await apiFetch(`/api/v1/chatbots/${chatbotId}/conversations/${selected}`, { method: "PATCH", body: { status: "closed" } });
                      await loadDetail(selected!);
                      await load();
                    })}>Close conversation</button>
                  )}
                </div>
              </div>

              <div className="max-h-[300px] space-y-2 overflow-y-auto">
                {detail.messages.map((m) => (
                  <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[80%] rounded-xl px-3 py-2 text-xs leading-5 ${m.role === "user" ? "bg-teal-600 text-white" : m.role === "agent" ? "border border-cyan-200 bg-cyan-50 text-cyan-900" : "bg-slate-100 text-slate-800"}`}>
                      <p className="mb-0.5 text-[10px] font-semibold uppercase opacity-60">{m.role}</p>
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    </div>
                  </div>
                ))}
                {detail.messages.length === 0 && <p className="text-xs text-slate-500">No messages.</p>}
              </div>

              {detail.conversation.status !== "closed" && (
                <form
                  className="flex gap-2 border-t border-slate-100 pt-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const text = reply.trim();
                    if (!text || !selected) return;
                    void run("reply", async () => {
                      await apiFetch(`/api/v1/chatbots/${chatbotId}/conversations/${selected}/reply`, { method: "POST", body: { body: text } });
                      setReply("");
                      await loadDetail(selected);
                    });
                  }}
                >
                  <input className="input" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply as human agent…" maxLength={4000} />
                  <button type="submit" className="btn-primary btn-sm shrink-0" disabled={busy !== null}>Send</button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
