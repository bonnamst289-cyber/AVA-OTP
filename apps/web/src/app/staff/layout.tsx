import Link from "next/link";
import { LogoutButton } from "@/components/dashboard-nav";
import { StaffNav } from "@/components/staff-nav";
import { requireStaff } from "@/lib/session";
import { titleCase } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const user = await requireStaff();
  return (
    <div className="min-h-screen bg-[#071019] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0b1725]/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-4">
            <Link href="/staff" className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-teal-500 text-sm font-black text-[#071019]">
                A
              </span>
              <span className="text-base font-extrabold tracking-tight text-white">
                AVA OTP <span className="ml-1 rounded bg-teal-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-teal-300">Admin</span>
              </span>
            </Link>
            <Link href="/" className="hidden text-xs text-slate-400 hover:text-white md:inline">
              Website ↗
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold leading-4 text-white">{user.name}</p>
              <p className="text-xs text-teal-300">{titleCase(user.roleName)}</p>
            </div>
            <LogoutButton className="btn btn-sm border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10" />
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
        <aside className="w-full shrink-0 lg:w-60">
          <div className="sticky top-22 rounded-2xl border border-white/10 bg-[#0b1725] p-2">
            <StaffNav />
          </div>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
