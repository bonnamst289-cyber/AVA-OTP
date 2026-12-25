"use client";

import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate } from "@/lib/format";

export function StaffContentClient({
  initialFaqs,
  initialAnnouncements,
  initialContacts,
}: {
  initialFaqs: any[];
  initialAnnouncements: any[];
  initialContacts: any[];
}) {
  const [faqs, setFaqs] = useState(initialFaqs);
  const [announcements, setAnnouncements] = useState(initialAnnouncements);
  const [contacts, setContacts] = useState(initialContacts);
  const [faqForm, setFaqForm] = useState({ question: "", answer: "", language: "en", category: "general" });
  const [annForm, setAnnForm] = useState({ title: "", excerpt: "", body: "", category: "announcement" });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    const res = await apiFetch<any>("/api/v1/staff/content");
    setFaqs(res.faqs);
    setAnnouncements(res.announcements);
    setContacts(res.contacts.rows ?? res.contacts);
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">Site Management</p>
        <h1 className="text-2xl font-extrabold tracking-tight text-white">FAQs, Announcements &amp; Contact Inbox</h1>
      </div>

      {error && <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div>}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
          <h2 className="text-base font-bold text-white">FAQs ({faqs.length})</h2>
          <form
            className="mt-3 space-y-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy("faq");
              setError(null);
              try {
                await apiFetch("/api/v1/staff/content", { method: "POST", body: { kind: "faq", ...faqForm } });
                setFaqForm({ question: "", answer: "", language: "en", category: "general" });
                await refresh();
                setNotice("FAQ added.");
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(null);
              }
            }}
          >
            <input required placeholder="Question" className="w-full rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-xs text-white" value={faqForm.question} onChange={(e) => setFaqForm({ ...faqForm, question: e.target.value })} />
            <textarea required placeholder="Answer" rows={2} className="w-full rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-xs text-white" value={faqForm.answer} onChange={(e) => setFaqForm({ ...faqForm, answer: e.target.value })} />
            <div className="flex gap-2">
              <select className="rounded-lg border border-white/15 bg-[#12233a] px-2 py-1.5 text-xs text-white" value={faqForm.language} onChange={(e) => setFaqForm({ ...faqForm, language: e.target.value })}>
                <option value="en">English</option>
                <option value="bn">বাংলা</option>
              </select>
              <button type="submit" disabled={busy === "faq"} className="btn btn-sm bg-teal-500 text-[#071019] hover:bg-teal-400">
                Add FAQ
              </button>
            </div>
          </form>
          <div className="mt-4 max-h-[300px] space-y-2 overflow-y-auto text-xs">
            {faqs.map((f) => (
              <div key={f.id} className="flex items-start justify-between gap-2 rounded-xl border border-white/10 bg-[#12233a]/40 p-3">
                <div>
                  <p className="font-semibold text-white">{f.question}</p>
                  <p className="mt-1 text-slate-400">{f.answer}</p>
                </div>
                <button
                  type="button"
                  className="text-rose-300 hover:underline"
                  onClick={async () => {
                    if (!window.confirm("Delete FAQ?")) return;
                    await apiFetch(`/api/v1/staff/content?kind=faq&id=${f.id}`, { method: "DELETE" });
                    await refresh();
                  }}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
          <h2 className="text-base font-bold text-white">Announcements ({announcements.length})</h2>
          <form
            className="mt-3 space-y-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy("ann");
              setError(null);
              try {
                await apiFetch("/api/v1/staff/content", { method: "POST", body: { kind: "announcement", ...annForm } });
                setAnnForm({ title: "", excerpt: "", body: "", category: "announcement" });
                await refresh();
                setNotice("Announcement published.");
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(null);
              }
            }}
          >
            <input required placeholder="Title" className="w-full rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-xs text-white" value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} />
            <input placeholder="Excerpt" className="w-full rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-xs text-white" value={annForm.excerpt} onChange={(e) => setAnnForm({ ...annForm, excerpt: e.target.value })} />
            <textarea required placeholder="Body" rows={2} className="w-full rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-xs text-white" value={annForm.body} onChange={(e) => setAnnForm({ ...annForm, body: e.target.value })} />
            <button type="submit" disabled={busy === "ann"} className="btn btn-sm bg-teal-500 text-[#071019] hover:bg-teal-400">
              Publish
            </button>
          </form>
          <div className="mt-4 max-h-[300px] space-y-2 overflow-y-auto text-xs">
            {announcements.map((a) => (
              <div key={a.id} className="flex items-start justify-between gap-2 rounded-xl border border-white/10 bg-[#12233a]/40 p-3">
                <div>
                  <p className="font-semibold text-white">{a.title}</p>
                  <p className="mt-0.5 text-slate-400">{a.status} · {formatDate(a.published_at || a.created_at)}</p>
                </div>
                <button
                  type="button"
                  className="text-rose-300 hover:underline"
                  onClick={async () => {
                    if (!window.confirm("Delete announcement?")) return;
                    await apiFetch(`/api/v1/staff/content?kind=announcement&id=${a.id}`, { method: "DELETE" });
                    await refresh();
                  }}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
        <h2 className="text-base font-bold text-white">Contact Messages ({contacts.length})</h2>
        <div className="mt-3 space-y-2 text-xs">
          {contacts.map((c) => (
            <div key={c.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-white/10 bg-[#12233a]/40 p-3">
              <div>
                <p className="font-semibold text-white">{c.name} · {c.email || c.phone}</p>
                <p className="mt-0.5 text-slate-300">{c.subject}</p>
                <p className="mt-1 text-slate-400">{c.message}</p>
              </div>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-200">{c.status}</span>
            </div>
          ))}
          {contacts.length === 0 && <p className="text-slate-400">No contact submissions yet.</p>}
        </div>
      </section>
    </div>
  );
}
