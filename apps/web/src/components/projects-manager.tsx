"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate, StatusBadge, titleCase } from "@/lib/format";

const SCOPES = ["otp.send", "otp.verify", "otp.read", "chatbot.chat", "campaigns.manage"];

interface ProjectDetail {
  project: any;
  domains: any[];
  apiKeys: any[];
}

export function ProjectsManager({ initial }: { initial: ProjectDetail[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [newSecret, setNewSecret] = useState<{ label: string; key: string } | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  async function run(id: string, action: () => Promise<void>) {
    setBusy(id);
    setError(null);
    setMessage(null);
    try {
      await action();
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function createProject(event: React.FormEvent) {
    event.preventDefault();
    await run("create-project", async () => {
      await apiFetch("/api/v1/projects", { method: "POST", body: { name, description: description || undefined } });
      setName("");
      setDescription("");
      setMessage("Project created.");
    });
  }

  return (
    <div className="space-y-6">
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {message && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</div>}
      {newSecret && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-bold text-amber-900">Copy your new API key now — it will not be shown again</p>
          <p className="mt-1 text-xs text-amber-800">{newSecret.label}</p>
          <code className="mt-2 block break-all rounded-lg bg-white px-3 py-2 font-mono text-sm text-slate-900 ring-1 ring-amber-200">{newSecret.key}</code>
          <button type="button" className="btn-dark btn-sm mt-3" onClick={() => setNewSecret(null)}>I have saved it</button>
        </div>
      )}

      <form className="card grid gap-4 p-5 sm:grid-cols-[1fr_1.5fr_auto]" onSubmit={createProject}>
        <div>
          <label className="label" htmlFor="project-name">Project name</label>
          <input id="project-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} placeholder="My mobile app" />
        </div>
        <div>
          <label className="label" htmlFor="project-desc">Description (optional)</label>
          <input id="project-desc" className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="Customer login verification" />
        </div>
        <div className="flex items-end">
          <button type="submit" className="btn-primary w-full sm:w-auto" disabled={busy !== null}>{busy === "create-project" ? "Creating…" : "Create project"}</button>
        </div>
      </form>

      {initial.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-600">Create your first project to organize API keys and messaging services.</div>
      ) : (
        initial.map(({ project, domains, apiKeys }) => (
          <ProjectCard
            key={project.id}
            data={{ project, domains, apiKeys }}
            busy={busy}
            run={run}
            setNewSecret={setNewSecret}
          />
        ))
      )}
    </div>
  );
}

function ProjectCard({
  data,
  busy,
  run,
  setNewSecret,
}: {
  data: ProjectDetail;
  busy: string | null;
  run: (id: string, action: () => Promise<void>) => Promise<void>;
  setNewSecret: (value: { label: string; key: string } | null) => void;
}) {
  const { project, domains, apiKeys } = data;
  const [domain, setDomain] = useState("");
  const [keyName, setKeyName] = useState("");
  const [keyKind, setKeyKind] = useState<"secret" | "public">("secret");
  const [scopes, setScopes] = useState<string[]>(["otp.send", "otp.verify", "otp.read", "chatbot.chat"]);
  const [expiresAt, setExpiresAt] = useState("");

  const toggleScope = (scope: string) =>
    setScopes((current) => (current.includes(scope) ? current.filter((s) => s !== scope) : [...current, scope]));

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900">{project.name}</h2>
            <StatusBadge status={project.status} />
          </div>
          <p className="mt-1 text-sm text-slate-600">{project.description || "No description"}</p>
          <p className="mt-1 font-mono text-[11px] text-slate-400">{project.id} · created {formatDate(project.createdAt)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {project.status === "active" ? (
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={busy !== null}
              onClick={() => run(`archive-${project.id}`, async () => {
                await apiFetch(`/api/v1/projects/${project.id}`, { method: "PATCH", body: { status: "archived" } });
              })}
            >
              Archive
            </button>
          ) : (
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={busy !== null}
              onClick={() => run(`activate-${project.id}`, async () => {
                await apiFetch(`/api/v1/projects/${project.id}`, { method: "PATCH", body: { status: "active" } });
              })}
            >
              Reactivate
            </button>
          )}
          <button
            type="button"
            className="btn-danger btn-sm"
            disabled={busy !== null}
            onClick={() => {
              if (!window.confirm("Delete this project? Its API keys will be revoked. This cannot be undone.")) return;
              void run(`delete-${project.id}`, async () => {
                await apiFetch(`/api/v1/projects/${project.id}`, { method: "DELETE" });
              });
            }}
          >
            Delete
          </button>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">Verified domains</h3>
          <p className="mt-1 text-xs text-slate-500">Domains associated with this project. Verify ownership by DNS TXT or HTTPS file.</p>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run(`domain-${project.id}`, async () => {
                await apiFetch(`/api/v1/projects/${project.id}/domains`, { method: "POST", body: { domain } });
                setDomain("");
              });
            }}
          >
            <input className="input" placeholder="example.com" value={domain} onChange={(e) => setDomain(e.target.value)} required />
            <button type="submit" className="btn-dark btn-sm" disabled={busy !== null}>Add domain</button>
          </form>
          <div className="mt-3 space-y-2">
            {domains.map((item) => (
              <div key={item.id} className="rounded-xl border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">{item.domain}</span>
                  <StatusBadge status={item.status} />
                </div>
                {item.verification ? (
                  <div className="mt-2 space-y-1 text-xs text-slate-600">
                    <p>TXT host: <code className="rounded bg-slate-100 px-1">{item.verification.dnsTxt.host}</code></p>
                    <p className="break-all">TXT value: <code className="rounded bg-slate-100 px-1">{item.verification.token}</code></p>
                    <p className="break-all">Or serve <code className="rounded bg-slate-100 px-1">https://{item.domain}/.well-known/ava-verification.txt</code> with the same value.</p>
                  </div>
                ) : null}
                <div className="mt-2 flex gap-2">
                  {item.status !== "verified" && (
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={busy !== null}
                      onClick={() => run(`verify-${item.id}`, async () => {
                        await apiFetch(`/api/v1/projects/${project.id}/domains/${item.id}/verify`, { method: "POST", body: {} });
                      })}
                    >
                      Verify now
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy !== null}
                    onClick={() => run(`rm-domain-${item.id}`, async () => {
                      await apiFetch(`/api/v1/projects/${project.id}/domains/${item.id}`, { method: "DELETE" });
                    })}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
            {domains.length === 0 && <p className="text-xs text-slate-400">No domains added to this project.</p>}
          </div>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">API keys</h3>
          <p className="mt-1 text-xs text-slate-500">Secret keys authenticate server-side API requests. Keys are hashed and only shown once.</p>
          <form
            className="mt-3 space-y-3 rounded-xl border border-slate-200 p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(`key-${project.id}`, async () => {
                const result = await apiFetch("/api/v1/api-keys", {
                  method: "POST",
                  body: {
                    name: keyName,
                    projectId: project.id,
                    kind: keyKind,
                    scopes: keyKind === "secret" ? scopes : undefined,
                    expiresAt: expiresAt || undefined,
                  },
                });
                setKeyName("");
                setExpiresAt("");
                setNewSecret({ label: `${project.name} — ${result.apiKey.name} (${result.apiKey.kind})`, key: result.key });
              });
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor={`key-name-${project.id}`}>Key name</label>
                <input id={`key-name-${project.id}`} className="input" value={keyName} onChange={(e) => setKeyName(e.target.value)} required minLength={2} maxLength={120} placeholder="Production server" />
              </div>
              <div>
                <label className="label" htmlFor={`key-kind-${project.id}`}>Key type</label>
                <select id={`key-kind-${project.id}`} className="input" value={keyKind} onChange={(e) => setKeyKind(e.target.value as "secret" | "public")}>
                  <option value="secret">Secret (server-side)</option>
                  <option value="public">Public (limited)</option>
                </select>
              </div>
            </div>
            {keyKind === "secret" && (
              <div>
                <span className="label">Scopes</span>
                <div className="flex flex-wrap gap-2">
                  {SCOPES.map((scope) => (
                    <label key={scope} className="flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-700">
                      <input type="checkbox" checked={scopes.includes(scope)} onChange={() => toggleScope(scope)} />
                      {scope}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div>
              <label className="label" htmlFor={`key-exp-${project.id}`}>Expiry (optional)</label>
              <input id={`key-exp-${project.id}`} type="datetime-local" className="input" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
            </div>
            <button type="submit" className="btn-primary btn-sm" disabled={busy !== null}>{busy === `key-${project.id}` ? "Creating…" : "Create API key"}</button>
          </form>

          <div className="mt-3 overflow-x-auto">
            <table className="table-base min-w-[560px]">
              <thead><tr><th>Name</th><th>Key</th><th>Scopes</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {apiKeys.map((key) => (
                  <tr key={key.id}>
                    <td>
                      <p className="font-semibold text-slate-900">{key.name}</p>
                      <p className="text-xs text-slate-500">{titleCase(key.kind)} · last used {key.lastUsedAt ? formatDate(key.lastUsedAt, true) : "never"}</p>
                    </td>
                    <td className="font-mono text-xs">{key.maskedKey}</td>
                    <td className="text-xs">{(key.scopes ?? []).join(", ") || "unrestricted"}</td>
                    <td>
                      <StatusBadge status={key.status} />
                      {key.expiresAt && <p className="mt-1 text-[11px] text-slate-400">Expires {formatDate(key.expiresAt)}</p>}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        {key.kind !== "widget" && key.status === "active" && (
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            disabled={busy !== null}
                            onClick={() => {
                              if (!window.confirm("Rotate this key? The old key will stop working immediately.")) return;
                              void run(`rotate-${key.id}`, async () => {
                                const result = await apiFetch(`/api/v1/api-keys/${key.id}/rotate`, { method: "POST", body: {} });
                                setNewSecret({ label: `${project.name} — ${key.name} (rotated)`, key: result.key });
                              });
                            }}
                          >
                            Rotate
                          </button>
                        )}
                        {key.status === "active" && (
                          <button
                            type="button"
                            className="btn-danger btn-sm"
                            disabled={busy !== null}
                            onClick={() => {
                              if (!window.confirm("Revoke this API key? Requests using it will fail.")) return;
                              void run(`revoke-${key.id}`, async () => {
                                await apiFetch(`/api/v1/api-keys/${key.id}`, { method: "DELETE" });
                              });
                            }}
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {apiKeys.length === 0 && <tr><td colSpan={5} className="py-5 text-center text-sm text-slate-500">No API keys for this project yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
