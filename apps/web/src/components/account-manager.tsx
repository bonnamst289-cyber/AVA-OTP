"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate, titleCase } from "@/lib/format";

interface Profile {
  name: string;
  email: string | null;
  companyName: string | null;
  country: string | null;
  address: string | null;
  timezone: string;
  preferredLanguage: string;
}

interface SessionRow {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
  current: boolean;
}

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export function AccountManager({
  profile,
  sessions,
  loginHistory,
  notifications,
}: {
  profile: Profile;
  sessions: SessionRow[];
  loginHistory: Array<{ id: number; method: string; status: string; ipAddress: string | null; createdAt: string }>;
  notifications: NotificationRow[];
}) {
  const router = useRouter();
  const [form, setForm] = useState(profile);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(id: string, action: () => Promise<void>, success?: string) {
    setBusy(id);
    setError(null);
    setNotice(null);
    try {
      await action();
      if (success) setNotice(success);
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
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      <form
        className="card p-5"
        onSubmit={(event) => {
          event.preventDefault();
          void run("profile", async () => {
            await apiFetch("/api/v1/account/profile", {
              method: "PATCH",
              body: {
                name: form.name,
                email: form.email || null,
                companyName: form.companyName || null,
                country: form.country || null,
                address: form.address || null,
                timezone: form.timezone,
                preferredLanguage: form.preferredLanguage,
              },
            });
            router.refresh();
          }, "Profile updated.");
        }}
      >
        <h2 className="text-base font-bold text-slate-900">Profile &amp; contact details</h2>
        <p className="mt-1 text-xs text-slate-500">Your email is required for checkout and payment receipts. Changing it requires re-verification when Google linking is used.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <label className="label" htmlFor="acc-name">Full name</label>
            <input id="acc-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} maxLength={120} />
          </div>
          <div>
            <label className="label" htmlFor="acc-email">Email address</label>
            <input id="acc-email" type="email" className="input" value={form.email ?? ""} onChange={(e) => setForm({ ...form, email: e.target.value })} maxLength={254} placeholder="you@example.com" />
          </div>
          <div>
            <label className="label" htmlFor="acc-company">Company (optional)</label>
            <input id="acc-company" className="input" value={form.companyName ?? ""} onChange={(e) => setForm({ ...form, companyName: e.target.value })} maxLength={160} />
          </div>
          <div>
            <label className="label" htmlFor="acc-country">Country (optional)</label>
            <input id="acc-country" className="input" value={form.country ?? ""} onChange={(e) => setForm({ ...form, country: e.target.value })} maxLength={80} placeholder="Bangladesh" />
          </div>
          <div className="md:col-span-2">
            <label className="label" htmlFor="acc-address">Billing address (optional)</label>
            <input id="acc-address" className="input" value={form.address ?? ""} onChange={(e) => setForm({ ...form, address: e.target.value })} maxLength={255} />
          </div>
          <div>
            <label className="label" htmlFor="acc-tz">Timezone</label>
            <input id="acc-tz" className="input" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} maxLength={64} placeholder="Asia/Dhaka" />
          </div>
          <div>
            <label className="label" htmlFor="acc-lang">Preferred language</label>
            <select id="acc-lang" className="input" value={form.preferredLanguage} onChange={(e) => setForm({ ...form, preferredLanguage: e.target.value })}>
              <option value="en">English</option>
              <option value="bn">বাংলা</option>
            </select>
          </div>
        </div>
        <button type="submit" className="btn-primary mt-4" disabled={busy !== null}>{busy === "profile" ? "Saving…" : "Save profile"}</button>
      </form>

      <section className="card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Active sessions</h2>
            <p className="mt-1 text-xs text-slate-500">Sign out individual devices or all other sessions if you suspect unauthorized access.</p>
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm"
            disabled={busy !== null}
            onClick={() => run("revoke-others", async () => {
              await apiFetch("/api/v1/account/sessions/revoke-others", { method: "POST", body: {} });
            }, "Other sessions revoked.")}
          >
            {busy === "revoke-others" ? "Revoking…" : "Sign out other devices"}
          </button>
        </div>
        <div className="table-wrap">
          <table className="table-base">
            <thead><tr><th>Device</th><th>IP address</th><th>Last seen</th><th>Expires</th><th></th></tr></thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id}>
                  <td className="max-w-[280px]">
                    <p className="truncate text-xs" title={session.userAgent ?? ""}>{session.userAgent || "Unknown device"}</p>
                    {session.current && <span className="badge mt-1 bg-teal-50 text-teal-700">Current session</span>}
                  </td>
                  <td className="text-xs">{session.ipAddress || "—"}</td>
                  <td className="text-xs text-slate-500">{formatDate(session.lastSeenAt ?? session.createdAt, true)}</td>
                  <td className="text-xs text-slate-500">{formatDate(session.expiresAt)}</td>
                  <td>
                    <button
                      type="button"
                      className="btn-danger btn-sm"
                      disabled={busy !== null}
                      onClick={() => {
                        if (!window.confirm(session.current ? "Sign out of this session now?" : "Revoke this session?")) return;
                        void run(`session-${session.id}`, async () => {
                          await apiFetch(`/api/v1/account/sessions/${session.id}`, { method: "DELETE" });
                          if (session.current) window.location.assign("/login");
                        });
                      }}
                    >
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card p-5" id="notifications">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">Notifications</h2>
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={busy !== null || notifications.every((n) => n.read_at)}
              onClick={() => run("read-all", async () => {
                await apiFetch("/api/v1/notifications/read-all", { method: "POST", body: {} });
              }, "All notifications marked as read.")}
            >
              Mark all read
            </button>
          </div>
          <div className="max-h-[420px] space-y-2 overflow-y-auto">
            {notifications.map((item) => (
              <div key={item.id} className={`rounded-xl border px-3 py-2.5 ${item.read_at ? "border-slate-100" : "border-teal-200 bg-teal-50/40"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className={`text-sm ${item.read_at ? "text-slate-600" : "font-semibold text-slate-900"}`}>{item.title}</p>
                    {item.body && <p className="mt-0.5 text-xs leading-5 text-slate-500">{item.body}</p>}
                    <p className="mt-1 text-[11px] text-slate-400">{formatDate(item.created_at, true)}</p>
                  </div>
                  {!item.read_at && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm shrink-0"
                      disabled={busy !== null}
                      onClick={() => run(`notif-${item.id}`, async () => {
                        await apiFetch(`/api/v1/notifications/${item.id}/read`, { method: "POST", body: {} });
                      })}
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            ))}
            {notifications.length === 0 && <p className="text-sm text-slate-500">No notifications.</p>}
          </div>
        </section>

        <section className="card p-5">
          <h2 className="mb-4 text-base font-bold text-slate-900">Recent login activity</h2>
          <div className="table-wrap">
            <table className="table-base min-w-0">
              <thead><tr><th>Method</th><th>Status</th><th>IP</th><th>When</th></tr></thead>
              <tbody>
                {loginHistory.map((row) => (
                  <tr key={row.id}>
                    <td>{titleCase(row.method)}</td>
                    <td className={row.status === "success" ? "text-emerald-700" : "text-rose-600"}>{titleCase(row.status)}</td>
                    <td className="text-xs">{row.ipAddress || "—"}</td>
                    <td className="text-xs text-slate-500">{formatDate(row.createdAt, true)}</td>
                  </tr>
                ))}
                {loginHistory.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-slate-500">No login history.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
