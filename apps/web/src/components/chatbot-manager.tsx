"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate } from "@/lib/format";
import { ChatbotKnowledgePanel } from "@/components/chatbot-knowledge-panel";
import { ChatbotConversationsPanel } from "@/components/chatbot-conversations-panel";

interface ProjectOption {
  id: string;
  name: string;
}

interface ChatbotListRow {
  id: string;
  projectId: string;
  name: string;
  domain: string | null;
  domainVerified: boolean;
  status: string;
  conversationCount?: number;
  requestCount?: number;
  keys?: { widget?: { prefix?: string; lastFour?: string } | null; api?: { prefix?: string; lastFour?: string } | null };
}

interface ChatbotDetail extends ChatbotListRow {
  verificationToken: string | null;
  systemPrompt: string | null;
  welcomeMessage: string | null;
  language: string;
  primaryColor: string;
  position: string;
  theme: string;
  handoverEnabled: boolean;
  handoverKeyword: string;
  updatedAt?: string;
  stats?: Record<string, number>;
}

const TABS = [
  ["settings", "Settings"],
  ["knowledge", "Knowledge"],
  ["conversations", "Conversations"],
  ["test", "Test & Embed"],
] as const;

function widgetStorageKey(chatbotId: string) {
  return `ava_widget_key_${chatbotId}`;
}

export function ChatbotManager({ initialChatbots, projects }: { initialChatbots: ChatbotListRow[]; projects: ProjectOption[] }) {
  const [chatbots, setChatbots] = useState(initialChatbots);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ChatbotDetail | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("settings");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newSecrets, setNewSecrets] = useState<{ widgetKey?: string; apiKey?: string } | null>(null);
  const [widgetKey, setWidgetKey] = useState("");
  const [verifyResult, setVerifyResult] = useState<string | null>(null);

  const [createForm, setCreateForm] = useState({
    name: "",
    projectId: projects[0]?.id ?? "",
    language: "auto",
    welcomeMessage: "",
    systemPrompt: "",
    primaryColor: "#0f766e",
    position: "bottom-right",
    theme: "light",
  });

  const [settings, setSettings] = useState({
    name: "",
    language: "auto",
    welcomeMessage: "",
    systemPrompt: "",
    primaryColor: "#0f766e",
    position: "bottom-right",
    theme: "light",
  });
  const [domain, setDomain] = useState("");
  const [testMessages, setTestMessages] = useState<Array<{ role: string; content: string }>>([]);
  const [testInput, setTestInput] = useState("");
  const [testConversationId, setTestConversationId] = useState<string | null>(null);
  const [visitorId] = useState(() => `test_${Math.random().toString(36).slice(2, 14)}`);

  const loadList = useCallback(async () => {
    const data = await apiFetch<{ chatbots: ChatbotListRow[] }>("/api/v1/chatbots");
    setChatbots(data.chatbots);
  }, []);

  const selectChatbot = useCallback(async (id: string) => {
    setSelectedId(id);
    setTab("settings");
    setError(null);
    setNotice(null);
    setVerifyResult(null);
    setNewSecrets(null);
    setTestMessages([]);
    setTestConversationId(null);
    setWidgetKey(localStorage.getItem(widgetStorageKey(id)) ?? "");
    const data = await apiFetch<{ chatbot: ChatbotDetail }>(`/api/v1/chatbots/${id}`);
    setDetail(data.chatbot);
    setSettings({
      name: data.chatbot.name,
      language: data.chatbot.language,
      welcomeMessage: data.chatbot.welcomeMessage ?? "",
      systemPrompt: data.chatbot.systemPrompt ?? "",
      primaryColor: data.chatbot.primaryColor,
      position: data.chatbot.position,
      theme: data.chatbot.theme,
    });
    setDomain(data.chatbot.domain ?? "");
  }, []);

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

  async function refreshDetail(id: string) {
    const data = await apiFetch<{ chatbot: ChatbotDetail }>(`/api/v1/chatbots/${id}`);
    setDetail(data.chatbot);
    return data.chatbot;
  }

  useEffect(() => {
    if (initialChatbots.length !== 1 || selectedId) return;
    let active = true;
    const onlyId = initialChatbots[0].id;
    apiFetch<{ chatbot: ChatbotDetail }>(`/api/v1/chatbots/${onlyId}`)
      .then((data) => {
        if (!active) return;
        setSelectedId(onlyId);
        setWidgetKey(localStorage.getItem(widgetStorageKey(onlyId)) ?? "");
        setDetail(data.chatbot);
        setSettings({
          name: data.chatbot.name,
          language: data.chatbot.language,
          welcomeMessage: data.chatbot.welcomeMessage ?? "",
          systemPrompt: data.chatbot.systemPrompt ?? "",
          primaryColor: data.chatbot.primaryColor,
          position: data.chatbot.position,
          theme: data.chatbot.theme,
        });
        setDomain(data.chatbot.domain ?? "");
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [initialChatbots, selectedId]);

  return (
    <div className="space-y-6">
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      {newSecrets && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-bold text-amber-900">Copy these keys now — they will not be shown again.</p>
          {newSecrets.widgetKey && (
            <div className="mt-2">
              <p className="text-xs font-semibold text-amber-800">Widget key</p>
              <code className="mt-1 block break-all rounded-lg bg-white px-3 py-2 text-xs text-slate-800">{newSecrets.widgetKey}</code>
            </div>
          )}
          {newSecrets.apiKey && (
            <div className="mt-2">
              <p className="text-xs font-semibold text-amber-800">Secret API key (chatbot.chat scope)</p>
              <code className="mt-1 block break-all rounded-lg bg-white px-3 py-2 text-xs text-slate-800">{newSecrets.apiKey}</code>
            </div>
          )}
        </div>
      )}

      <section className="card p-5">
        <h2 className="text-base font-bold text-slate-900">Create a chatbot</h2>
        <p className="mt-1 text-xs text-slate-500">Each chatbot belongs to an active project and requires an active AI Chatbot package with credits.</p>
        <form
          className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run("create", async () => {
              const result = await apiFetch<{ chatbot: ChatbotDetail; widgetKey: string; apiKey: string }>("/api/v1/chatbots", {
                method: "POST",
                body: createForm,
              });
              setNewSecrets({ widgetKey: result.widgetKey, apiKey: result.apiKey });
              localStorage.setItem(widgetStorageKey(result.chatbot.id), result.widgetKey);
              await loadList();
              await selectChatbot(result.chatbot.id);
              setNewSecrets({ widgetKey: result.widgetKey, apiKey: result.apiKey });
              setCreateForm({ ...createForm, name: "", welcomeMessage: "", systemPrompt: "" });
              return "Chatbot created.";
            });
          }}
        >
          <div>
            <label className="label" htmlFor="cb-name">Name</label>
            <input id="cb-name" className="input" value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} required minLength={2} maxLength={120} />
          </div>
          <div>
            <label className="label" htmlFor="cb-project">Project</label>
            <select id="cb-project" className="input" value={createForm.projectId} onChange={(e) => setCreateForm({ ...createForm, projectId: e.target.value })} required>
              <option value="">Select a project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="cb-lang">Language</label>
            <select id="cb-lang" className="input" value={createForm.language} onChange={(e) => setCreateForm({ ...createForm, language: e.target.value })}>
              <option value="auto">Auto detect</option>
              <option value="en">English</option>
              <option value="bn">বাংলা</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="cb-welcome">Welcome message</label>
            <input id="cb-welcome" className="input" value={createForm.welcomeMessage} onChange={(e) => setCreateForm({ ...createForm, welcomeMessage: e.target.value })} maxLength={500} placeholder="Hi! How can I help you today?" />
          </div>
          <div>
            <label className="label" htmlFor="cb-color">Primary color</label>
            <input id="cb-color" type="color" className="input h-[42px] p-1" value={createForm.primaryColor} onChange={(e) => setCreateForm({ ...createForm, primaryColor: e.target.value })} />
          </div>
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="label" htmlFor="cb-pos">Position</label>
              <select id="cb-pos" className="input" value={createForm.position} onChange={(e) => setCreateForm({ ...createForm, position: e.target.value })}>
                <option value="bottom-right">Bottom right</option>
                <option value="bottom-left">Bottom left</option>
              </select>
            </div>
            <div className="flex-1">
              <label className="label" htmlFor="cb-theme">Theme</label>
              <select id="cb-theme" className="input" value={createForm.theme} onChange={(e) => setCreateForm({ ...createForm, theme: e.target.value })}>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
          </div>
          <div className="md:col-span-2 lg:col-span-3">
            <label className="label" htmlFor="cb-prompt">System prompt (optional)</label>
            <textarea id="cb-prompt" className="input min-h-[70px]" value={createForm.systemPrompt} onChange={(e) => setCreateForm({ ...createForm, systemPrompt: e.target.value })} maxLength={8000} placeholder="You are a helpful customer support assistant for ACME Ltd. Keep answers concise." />
          </div>
          <div className="md:col-span-2 lg:col-span-3">
            <button type="submit" className="btn-primary" disabled={busy !== null || projects.length === 0}>{busy === "create" ? "Creating…" : "Create chatbot"}</button>
            {projects.length === 0 && <span className="ml-3 text-xs text-amber-700">Create an active project first to own a chatbot.</span>}
          </div>
        </form>
      </section>

      <section className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <aside className="space-y-2">
          <h2 className="px-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Your chatbots</h2>
          {chatbots.map((bot) => (
            <button
              key={bot.id}
              type="button"
              onClick={() => void run(`select-${bot.id}`, async () => { await selectChatbot(bot.id); })}
              className={`block w-full rounded-xl border p-3 text-left transition ${selectedId === bot.id ? "border-teal-400 bg-teal-50/60" : "border-slate-200 bg-white hover:border-slate-300"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold text-slate-900">{bot.name}</span>
                <span className={`badge ${bot.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{bot.status}</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{bot.domain || "No domain set"} {bot.domainVerified ? "· verified" : bot.domain ? "· unverified" : ""}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">{bot.conversationCount ?? 0} conversations · {bot.requestCount ?? 0} AI requests</p>
            </button>
          ))}
          {chatbots.length === 0 && <p className="px-2 text-xs text-slate-500">No chatbots yet.</p>}
        </aside>

        <div className="min-w-0">
          {!selectedId || !detail ? (
            <div className="card p-8 text-center text-sm text-slate-500">Create or select a chatbot to configure it.</div>
          ) : (
            <div className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{detail.name}</h2>
                  <p className="mt-1 text-xs text-slate-500">ID {detail.id} · {detail.status} · {detail.handoverEnabled ? `human handover on "${detail.handoverKeyword}"` : "AI-only"}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy !== null}
                    onClick={() => void run("status", async () => {
                      const next = detail.status === "active" ? "disabled" : "active";
                      await apiFetch(`/api/v1/chatbots/${detail.id}/status`, { method: "POST", body: { status: next } });
                      await refreshDetail(detail.id);
                      await loadList();
                      return next === "active" ? "Chatbot enabled." : "Chatbot disabled.";
                    })}
                  >
                    {detail.status === "active" ? "Disable" : "Enable"}
                  </button>
                  <button
                    type="button"
                    className="btn-danger btn-sm"
                    disabled={busy !== null}
                    onClick={() => {
                      if (!window.confirm("Delete this chatbot and revoke its keys? This cannot be undone.")) return;
                      void run("delete", async () => {
                        await apiFetch(`/api/v1/chatbots/${detail.id}`, { method: "DELETE" });
                        localStorage.removeItem(widgetStorageKey(detail.id));
                        setSelectedId(null);
                        setDetail(null);
                        await loadList();
                        return "Chatbot deleted.";
                      });
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-1 border-b border-slate-200">
                {TABS.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`rounded-t-lg px-3 py-2 text-xs font-semibold ${tab === key ? "border-b-2 border-teal-600 text-teal-700" : "text-slate-500 hover:text-slate-700"}`}
                    onClick={() => setTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="pt-4">
                {tab === "settings" && (
                  <div className="space-y-5">
                    <form
                      className="grid gap-4 md:grid-cols-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void run("save-settings", async () => {
                          await apiFetch(`/api/v1/chatbots/${detail.id}`, { method: "PATCH", body: settings });
                          await refreshDetail(detail.id);
                          await loadList();
                          return "Chatbot settings saved.";
                        });
                      }}
                    >
                      <div>
                        <label className="label" htmlFor="st-name">Name</label>
                        <input id="st-name" className="input" value={settings.name} onChange={(e) => setSettings({ ...settings, name: e.target.value })} required minLength={2} maxLength={120} />
                      </div>
                      <div>
                        <label className="label" htmlFor="st-lang">Language</label>
                        <select id="st-lang" className="input" value={settings.language} onChange={(e) => setSettings({ ...settings, language: e.target.value })}>
                          <option value="auto">Auto detect</option>
                          <option value="en">English</option>
                          <option value="bn">বাংলা</option>
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className="label" htmlFor="st-welcome">Welcome message</label>
                        <input id="st-welcome" className="input" value={settings.welcomeMessage} onChange={(e) => setSettings({ ...settings, welcomeMessage: e.target.value })} maxLength={500} />
                      </div>
                      <div className="md:col-span-2">
                        <label className="label" htmlFor="st-prompt">System prompt</label>
                        <textarea id="st-prompt" className="input min-h-[110px]" value={settings.systemPrompt} onChange={(e) => setSettings({ ...settings, systemPrompt: e.target.value })} maxLength={8000} />
                      </div>
                      <div>
                        <label className="label" htmlFor="st-color">Primary color</label>
                        <input id="st-color" type="color" className="input h-[42px] p-1" value={settings.primaryColor} onChange={(e) => setSettings({ ...settings, primaryColor: e.target.value })} />
                      </div>
                      <div className="flex gap-3">
                        <div className="flex-1">
                          <label className="label" htmlFor="st-pos">Position</label>
                          <select id="st-pos" className="input" value={settings.position} onChange={(e) => setSettings({ ...settings, position: e.target.value })}>
                            <option value="bottom-right">Bottom right</option>
                            <option value="bottom-left">Bottom left</option>
                          </select>
                        </div>
                        <div className="flex-1">
                          <label className="label" htmlFor="st-theme">Theme</label>
                          <select id="st-theme" className="input" value={settings.theme} onChange={(e) => setSettings({ ...settings, theme: e.target.value })}>
                            <option value="light">Light</option>
                            <option value="dark">Dark</option>
                          </select>
                        </div>
                      </div>
                      <div className="md:col-span-2">
                        <button type="submit" className="btn-primary" disabled={busy !== null}>{busy === "save-settings" ? "Saving…" : "Save settings"}</button>
                      </div>
                    </form>

                    <div className="border-t border-slate-100 pt-4">
                      <h3 className="text-sm font-bold text-slate-900">Domain &amp; verification</h3>
                      <p className="mt-1 text-xs text-slate-500">Required before the widget can be embedded on a public site. Publish either a DNS TXT record or the HTTPS verification file, then verify.</p>
                      <form
                        className="mt-3 flex flex-wrap items-end gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void run("domain", async () => {
                            const data = await apiFetch<{ chatbot: ChatbotDetail }>(`/api/v1/chatbots/${detail.id}/domain`, {
                              method: "PATCH",
                              body: { domain: domain.trim() || null },
                            });
                            setDetail(data.chatbot);
                            await loadList();
                            return domain.trim() ? "Domain saved. Complete verification below." : "Domain cleared.";
                          });
                        }}
                      >
                        <div className="min-w-[220px] flex-1">
                          <label className="label" htmlFor="st-domain">Allowed domain</label>
                          <input id="st-domain" className="input" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="example.com" maxLength={253} />
                        </div>
                        <button type="submit" className="btn-ghost" disabled={busy !== null}>{busy === "domain" ? "Saving…" : "Save domain"}</button>
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={busy !== null || !detail.domain || detail.domainVerified}
                          onClick={() => void run("verify", async () => {
                            const result = await apiFetch<{ verified: boolean; message: string }>(`/api/v1/chatbots/${detail.id}/domain/verify`, { method: "POST", body: {} });
                            await refreshDetail(detail.id);
                            setVerifyResult(result.message);
                            return result.verified ? "Domain verified." : undefined;
                          })}
                        >
                          Verify domain
                        </button>
                      </form>
                      {detail.domain && !detail.domainVerified && detail.verificationToken && (
                        <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs">
                          <p className="font-semibold text-slate-700">Verification token</p>
                          <code className="mt-1 block break-all rounded bg-white px-2 py-1.5 text-slate-800">{detail.verificationToken}</code>
                          <p className="mt-2 text-slate-600">DNS TXT record: host <code className="rounded bg-white px-1">_ava-verification.{detail.domain}</code> value <code className="rounded bg-white px-1">{detail.verificationToken}</code></p>
                          <p className="mt-1 text-slate-600">Or HTTPS text file: <code className="break-all rounded bg-white px-1">https://{detail.domain}/.well-known/ava-verification.txt</code> containing the token.</p>
                          {verifyResult && <p className="mt-2 font-medium text-amber-700">{verifyResult}</p>}
                        </div>
                      )}
                      {detail.domainVerified && <p className="mt-2 text-xs font-semibold text-emerald-700">✓ {detail.domain} is verified.</p>}
                    </div>

                    <div className="border-t border-slate-100 pt-4">
                      <h3 className="text-sm font-bold text-slate-900">Keys</h3>
                      <div className="mt-2 grid gap-2 text-xs md:grid-cols-2">
                        <div className="rounded-xl border border-slate-200 p-3">
                          <p className="font-semibold text-slate-700">Widget key</p>
                          <p className="mt-1 text-slate-500">{detail.keys?.widget ? `${detail.keys.widget.prefix ?? "ava_wid_"}••••${detail.keys.widget.lastFour ?? ""}` : "Not available"}</p>
                          <button
                            type="button"
                            className="btn-ghost btn-sm mt-2"
                            disabled={busy !== null}
                            onClick={() => {
                              if (!window.confirm("Rotate the widget key? The old key stops working immediately and embedded widgets will break.")) return;
                              void run("rotate-widget", async () => {
                                const res = await apiFetch<{ rotated: { key: string } }>(`/api/v1/chatbots/${detail.id}/rotate`, { method: "POST", body: { kind: "widget" } });
                                localStorage.setItem(widgetStorageKey(detail.id), res.rotated.key);
                                setWidgetKey(res.rotated.key);
                                setNewSecrets({ widgetKey: res.rotated.key });
                                await refreshDetail(detail.id);
                                return "Widget key rotated.";
                              });
                            }}
                          >
                            Rotate widget key
                          </button>
                        </div>
                        <div className="rounded-xl border border-slate-200 p-3">
                          <p className="font-semibold text-slate-700">Secret API key (chatbot.chat)</p>
                          <p className="mt-1 text-slate-500">{detail.keys?.api ? `${detail.keys.api.prefix ?? "ava_sec_"}••••${detail.keys.api.lastFour ?? ""}` : "Not available"}</p>
                          <button
                            type="button"
                            className="btn-ghost btn-sm mt-2"
                            disabled={busy !== null}
                            onClick={() => {
                              if (!window.confirm("Rotate the secret API key? Existing integrations using it will fail.")) return;
                              void run("rotate-api", async () => {
                                const res = await apiFetch<{ rotated: { key: string } }>(`/api/v1/chatbots/${detail.id}/rotate`, { method: "POST", body: { kind: "api" } });
                                setNewSecrets({ apiKey: res.rotated.key });
                                await refreshDetail(detail.id);
                                return "Secret API key rotated.";
                              });
                            }}
                          >
                            Rotate API key
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {tab === "knowledge" && <ChatbotKnowledgePanel chatbotId={detail.id} />}
                {tab === "conversations" && <ChatbotConversationsPanel chatbotId={detail.id} />}

                {tab === "test" && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">Embed on your website</h3>
                      <p className="mt-1 text-xs text-slate-500">Add this script tag before <code>&lt;/body&gt;</code> on pages of your verified domain.</p>
                      {widgetKey ? (
                        <code className="mt-2 block break-all rounded-lg bg-slate-900 px-3 py-2 text-xs text-emerald-200">
                          {`<script src="${typeof window !== "undefined" ? window.location.origin : ""}/widget.js" data-ava-widget="${widgetKey}" async></script>`}
                        </code>
                      ) : (
                        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Widget key is only shown once at creation or rotation. Rotate the widget key in Settings to get a new one, or retrieve it from your project API keys list.</p>
                      )}
                    </div>

                    <div className="border-t border-slate-100 pt-4">
                      <h3 className="text-sm font-bold text-slate-900">Test the widget chat</h3>
                      <p className="mt-1 text-xs text-slate-500">Test your chatbot from the dashboard without domain origin restrictions. Replies use the same AI pipeline and credits as the live widget.</p>
                      <div className="mt-3 max-h-[280px] space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3">
                        {testMessages.map((m, index) => (
                          <div key={index} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                            <div className={`max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-xs leading-5 ${m.role === "user" ? "bg-teal-600 text-white" : "bg-white text-slate-800 shadow-sm"}`}>{m.content}</div>
                          </div>
                        ))}
                        {testMessages.length === 0 && <p className="text-xs text-slate-400">Send a message to preview how the chatbot replies.</p>}
                      </div>
                      <form
                        className="mt-2 flex gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const text = testInput.trim();
                          if (!text) return;
                          setError(null);
                          setTestMessages((prev) => [...prev, { role: "user", content: text }]);
                          setTestInput("");
                          void run("test-chat", async () => {
                            const res = await apiFetch<{ conversationId: string; reply?: string | null; message?: string; handedOver?: boolean }>(`/api/v1/chatbots/${detail.id}/test`, {
                              method: "POST",
                              body: { message: text, conversationId: testConversationId, visitorId, pageUrl: window.location.href },
                            });
                            if (res.conversationId) setTestConversationId(res.conversationId);
                            setTestMessages((prev) => [...prev, { role: "assistant", content: res.reply || res.message || "(no reply)" }]);
                          });
                        }}
                      >
                        <input className="input" value={testInput} onChange={(e) => setTestInput(e.target.value)} placeholder="Ask something…" disabled={busy === "test-chat"} maxLength={2000} />
                        <button type="submit" className="btn-primary btn-sm shrink-0" disabled={busy === "test-chat"}>{busy === "test-chat" ? "Sending…" : "Send"}</button>
                        <button type="button" className="btn-ghost btn-sm shrink-0" onClick={() => { setTestMessages([]); setTestConversationId(null); }}>Reset</button>
                      </form>
                      <p className="mt-2 text-[11px] text-slate-400">Last updated {formatDate(detail.updatedAt ?? new Date().toISOString(), true)}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
