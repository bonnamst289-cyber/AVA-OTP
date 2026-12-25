import { getOwnProfile, listNotifications, listOwnLoginHistory, listUserSessions } from "@ava-otp/core";
import { AccountManager } from "@/components/account-manager";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account & Sessions" };

export default async function AccountPage() {
  const user = await requireUser();
  const [profile, sessions, history, notifications] = await Promise.all([
    getOwnProfile(user.id),
    listUserSessions(user.id, user.sessionId),
    listOwnLoginHistory(user.id, 30),
    listNotifications(user.id, 40),
  ]);
  const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : String(value ?? ""));
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-700">Your account</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Account &amp; sessions</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">Update contact details, review notifications, and manage the devices signed in to your account.</p>
      </div>
      <AccountManager
        profile={{
          name: profile.name,
          email: profile.email,
          companyName: profile.companyName,
          country: profile.country,
          address: profile.address,
          timezone: profile.timezone,
          preferredLanguage: profile.preferredLanguage,
        }}
        sessions={sessions.map((s: any) => ({
          id: s.id,
          ipAddress: s.ipAddress,
          userAgent: s.userAgent,
          createdAt: iso(s.createdAt),
          lastSeenAt: s.lastSeenAt ? iso(s.lastSeenAt) : null,
          expiresAt: iso(s.expiresAt),
          current: Boolean(s.current),
        }))}
        loginHistory={history.map((h: any) => ({
          id: h.id,
          method: h.method,
          status: h.status,
          ipAddress: h.ipAddress,
          createdAt: iso(h.createdAt),
        }))}
        notifications={notifications.rows.map((n: any) => ({
          id: n.id,
          type: n.type,
          title: n.title,
          body: n.body,
          link: n.link,
          read_at: n.read_at ? iso(n.read_at) : null,
          created_at: iso(n.created_at),
        }))}
      />
    </div>
  );
}
