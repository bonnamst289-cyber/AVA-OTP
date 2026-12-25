import Link from "next/link";
import { isStaffRole } from "@ava-otp/core";
import { DashboardNav, LogoutButton } from "@/components/dashboard-nav";
import { Brand } from "@/components/site-chrome";
import { getSessionUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { titleCase } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const staff = isStaffRole(user.roleId);
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-5">
            <Brand />
            <Link href="/" className="hidden text-sm text-slate-500 hover:text-teal-700 md:inline">← Website</Link>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold leading-4 text-slate-900">{user.name}</p>
              <p className="text-xs text-slate-500">{titleCase(user.roleName)}</p>
            </div>
            <span className="grid h-9 w-9 place-items-center rounded-full bg-teal-700 text-sm font-bold text-white">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
            <LogoutButton />
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
        <aside className="w-full shrink-0 lg:w-60">
          <div className="card sticky top-22 p-2">
            <DashboardNav isStaff={staff} />
          </div>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
