"use client";

import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate, titleCase } from "@/lib/format";

export function StaffUsersClient({
  initialDevelopers,
  initialStaff,
  roles,
  canManage,
}: {
  initialDevelopers: any[];
  initialStaff: any[];
  roles: Array<{ id: string; name: string; description: string }>;
  canManage: boolean;
}) {
  const [developers, setDevelopers] = useState(initialDevelopers);
  const [staff, setStaff] = useState(initialStaff);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [promote, setPromote] = useState({ phone: "", name: "", email: "", roleId: "support_agent" });

  async function refreshDevs(q = search) {
    const res = await apiFetch<{ rows: any[] }>(`/api/v1/staff/developers?search=${encodeURIComponent(q)}&limit=50`);
    setDevelopers(res.rows);
  }

  async function refreshStaff() {
    const res = await apiFetch<{ staff: any[] }>("/api/v1/staff/staff");
    setStaff(res.staff);
  }

  async function toggleDeveloper(id: string, nextStatus: "active" | "suspended") {
    if (!window.confirm(`Set developer status to ${nextStatus}?`)) return;
    setBusy(id);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/staff/developers/${id}`, { method: "PATCH", body: { status: nextStatus } });
      await refreshDevs();
      setNotice(`Developer marked ${nextStatus}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function toggleStaff(id: string, nextStatus: "active" | "suspended") {
    if (!window.confirm(`Set staff status to ${nextStatus}?`)) return;
    setBusy(id);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/staff/staff/${id}`, { method: "PATCH", body: { status: nextStatus } });
      await refreshStaff();
      setNotice(`Staff account marked ${nextStatus}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">Access Control</p>
        <h1 className="text-2xl font-extrabold tracking-tight text-white">Developers &amp; Staff</h1>
      </div>

      {error && <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div>}

      <section className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white">Developers ({developers.length})</h2>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void refreshDevs(search).catch((err) => setError(errorMessage(err)));
            }}
          >
            <input
              className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-1.5 text-sm text-white placeholder:text-slate-400"
              placeholder="Search name, phone, email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button type="submit" className="btn btn-sm bg-teal-500 text-[#071019] hover:bg-teal-400">
              Search
            </button>
          </form>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs uppercase text-slate-400">
                <th className="py-2 pr-4">Developer</th>
                <th className="py-2 pr-4">Contact</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Joined</th>
                {canManage && <th className="py-2 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {developers.map((dev) => (
                <tr key={dev.id}>
                  <td className="py-2.5 pr-4 font-semibold text-white">{dev.name}</td>
                  <td className="py-2.5 pr-4 text-xs text-slate-300">
                    <div>{dev.phone || "—"}</div>
                    <div className="text-slate-400">{dev.email || "—"}</div>
                  </td>
                  <td className="py-2.5 pr-4">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${dev.status === "active" ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"}`}>
                      {dev.status}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-slate-400">{formatDate(dev.created_at || dev.createdAt)}</td>
                  {canManage && (
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        disabled={busy === dev.id}
                        className="btn btn-sm border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
                        onClick={() => void toggleDeveloper(dev.id, dev.status === "active" ? "suspended" : "active")}
                      >
                        {dev.status === "active" ? "Suspend" : "Activate"}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {developers.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-xs text-slate-400">No developers matched.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
        <h2 className="text-base font-bold text-white">Staff Accounts ({staff.length})</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs uppercase text-slate-400">
                <th className="py-2 pr-4">Name</th>
                <th className="py-2 pr-4">Phone</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2 pr-4">Status</th>
                {canManage && <th className="py-2 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {staff.map((member) => (
                <tr key={member.id}>
                  <td className="py-2.5 pr-4 font-semibold text-white">{member.name}</td>
                  <td className="py-2.5 pr-4 text-xs text-slate-300">{member.phone}</td>
                  <td className="py-2.5 pr-4 text-xs text-teal-300">{titleCase(member.role_name || member.roleId || member.role_id)}</td>
                  <td className="py-2.5 pr-4">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${member.status === "active" ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"}`}>
                      {member.status}
                    </span>
                  </td>
                  {canManage && (
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        disabled={busy === member.id || (member.role_id || member.roleId) === "super_admin"}
                        className="btn btn-sm border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
                        onClick={() => void toggleStaff(member.id, member.status === "active" ? "suspended" : "active")}
                      >
                        {member.status === "active" ? "Suspend" : "Activate"}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {canManage && (
          <form
            className="mt-5 grid gap-3 border-t border-white/10 pt-5 sm:grid-cols-2 lg:grid-cols-5"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy("promote");
              setError(null);
              setNotice(null);
              try {
                await apiFetch("/api/v1/staff/staff", { method: "POST", body: promote });
                setPromote({ phone: "", name: "", email: "", roleId: "support_agent" });
                await refreshStaff();
                setNotice("Staff member added/updated.");
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(null);
              }
            }}
          >
            <input required className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-sm text-white" placeholder="+8801XXXXXXXXX" value={promote.phone} onChange={(e) => setPromote({ ...promote, phone: e.target.value })} />
            <input required className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-sm text-white" placeholder="Full name" value={promote.name} onChange={(e) => setPromote({ ...promote, name: e.target.value })} />
            <input className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-sm text-white" placeholder="Email (optional)" value={promote.email} onChange={(e) => setPromote({ ...promote, email: e.target.value })} />
            <select className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-sm text-white" value={promote.roleId} onChange={(e) => setPromote({ ...promote, roleId: e.target.value })}>
              {roles.filter((r) => r.id !== "developer" && r.id !== "super_admin").map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
            <button type="submit" disabled={busy === "promote"} className="btn bg-teal-500 text-[#071019] hover:bg-teal-400">
              Add / Promote
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
