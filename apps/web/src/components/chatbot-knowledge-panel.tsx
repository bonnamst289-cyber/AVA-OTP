"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate } from "@/lib/format";

interface KnowledgeEntry {
  id: string;
  question: string;
  answer: string;
  language: string;
  status: string;
  sort_order: number;
}

interface DocumentRow {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  characters: number;
  status: string;
  createdAt: string;
}

export function ChatbotKnowledgePanel({ chatbotId }: { chatbotId: string }) {
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [language, setLanguage] = useState("en");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [k, d] = await Promise.all([
      apiFetch<{ entries: KnowledgeEntry[] }>(`/api/v1/chatbots/${chatbotId}/knowledge`),
      apiFetch<{ documents: DocumentRow[] }>(`/api/v1/chatbots/${chatbotId}/documents`),
    ]);
    setEntries(k.entries);
    setDocuments(d.documents);
  }, [chatbotId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ entries: KnowledgeEntry[] }>(`/api/v1/chatbots/${chatbotId}/knowledge`),
      apiFetch<{ documents: DocumentRow[] }>(`/api/v1/chatbots/${chatbotId}/documents`),
    ])
      .then(([k, d]) => {
        if (!active) return;
        setEntries(k.entries);
        setDocuments(d.documents);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [chatbotId]);

  async function run(id: string, action: () => Promise<string | void>) {
    setBusy(id);
    setError(null);
    setNotice(null);
    try {
      const message = await action();
      await load();
      if (message) setNotice(message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      <div>
        <h3 className="text-base font-bold text-slate-900">FAQ knowledge</h3>
        <p className="mt-1 text-xs text-slate-500">Curated Q&amp;A answers are matched before calling the AI provider, saving tokens and improving accuracy.</p>
        <form
          className="mt-3 space-y-3 rounded-xl border border-slate-200 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run("add", async () => {
              await apiFetch(`/api/v1/chatbots/${chatbotId}/knowledge`, {
                method: "POST",
                body: { question, answer, language },
              });
              setQuestion("");
              setAnswer("");
              return "FAQ entry added.";
            });
          }}
        >
          <div className="grid gap-3 md:grid-cols-3">
            <div className="md:col-span-2">
              <label className="label" htmlFor="kb-q">Question</label>
              <input id="kb-q" className="input" value={question} onChange={(e) => setQuestion(e.target.value)} required minLength={3} maxLength={500} placeholder="What are your delivery hours?" />
            </div>
            <div>
              <label className="label" htmlFor="kb-lang">Language</label>
              <select id="kb-lang" className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>
                <option value="en">English</option>
                <option value="bn">বাংলা</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="kb-a">Answer</label>
            <textarea id="kb-a" className="input min-h-[70px]" value={answer} onChange={(e) => setAnswer(e.target.value)} required maxLength={5000} />
          </div>
          <button type="submit" className="btn-primary btn-sm" disabled={busy !== null}>{busy === "add" ? "Adding…" : "Add FAQ entry"}</button>
        </form>

        <div className="mt-3 space-y-2">
          {entries.map((entry) => (
            <div key={entry.id} className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{entry.question}</p>
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-600">{entry.answer}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{entry.language === "bn" ? "বাংলা" : "English"} · order {entry.sort_order} · {entry.status}</p>
                </div>
                <div className="flex shrink-0 flex-col gap-1.5">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy !== null}
                    onClick={() => void run(`toggle-${entry.id}`, async () => {
                      await apiFetch(`/api/v1/chatbots/${chatbotId}/knowledge/${entry.id}`, {
                        method: "PATCH",
                        body: { status: entry.status === "active" ? "inactive" : "active" },
                      });
                    })}
                  >
                    {entry.status === "active" ? "Disable" : "Enable"}
                  </button>
                  <button
                    type="button"
                    className="btn-danger btn-sm"
                    disabled={busy !== null}
                    onClick={() => {
                      if (!window.confirm("Delete this FAQ entry?")) return;
                      void run(`del-${entry.id}`, async () => {
                        await apiFetch(`/api/v1/chatbots/${chatbotId}/knowledge/${entry.id}`, { method: "DELETE" });
                      });
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
          {entries.length === 0 && <p className="text-xs text-slate-500">No FAQ entries yet.</p>}
        </div>
      </div>

      <div className="border-t border-slate-100 pt-4">
        <h3 className="text-base font-bold text-slate-900">Knowledge documents</h3>
        <p className="mt-1 text-xs text-slate-500">Upload plain text-based documents (TXT, MD, CSV, JSON, HTML). PDF and Word files are not supported.</p>
        <label className={`btn-ghost btn-sm mt-3 inline-flex cursor-pointer ${busy !== null ? "pointer-events-none opacity-60" : ""}`}>
          {busy === "upload" ? "Uploading…" : "Upload document"}
          <input
            type="file"
            accept=".txt,.md,.markdown,.csv,.json,.html,.htm,text/plain,text/markdown,text/csv,application/json,text/html"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              if (file.size > 4 * 1024 * 1024) {
                setError("Documents must be 4 MB or smaller.");
                return;
              }
              void run("upload", async () => {
                const base64 = await new Promise<string>((resolve, reject) => {
                  const reader = new FileReader();
                  reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
                  reader.onerror = () => reject(new Error("Could not read file."));
                  reader.readAsDataURL(file);
                });
                await apiFetch(`/api/v1/chatbots/${chatbotId}/documents`, {
                  method: "POST",
                  body: { fileName: file.name, mimeType: file.type || "text/plain", data: base64 },
                });
                return `Uploaded ${file.name}.`;
              });
            }}
          />
        </label>
        <div className="mt-3 space-y-2">
          {documents.map((doc) => (
            <div key={doc.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-800">{doc.fileName}</p>
                <p className="text-[11px] text-slate-400">{doc.mimeType} · {(doc.sizeBytes / 1024).toFixed(1)} KB · {doc.characters} characters · {formatDate(doc.createdAt, true)}</p>
              </div>
              <button
                type="button"
                className="btn-danger btn-sm shrink-0"
                disabled={busy !== null}
                onClick={() => {
                  if (!window.confirm("Delete this document from chatbot knowledge?")) return;
                  void run(`doc-${doc.id}`, async () => {
                    await apiFetch(`/api/v1/chatbots/${chatbotId}/documents/${doc.id}`, { method: "DELETE" });
                  });
                }}
              >
                Delete
              </button>
            </div>
          ))}
          {documents.length === 0 && <p className="text-xs text-slate-500">No documents uploaded.</p>}
        </div>
      </div>
    </div>
  );
}
