import Link from "next/link";
import { getSessionUser } from "@/lib/session";
import { isStaffRole } from "@ava-otp/core";
import { ShopHeaderButtons } from "@/components/shop-header-buttons";

export function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <Link href="/" className="group flex items-center gap-2.5">
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-teal-500 via-cyan-500 to-teal-600 text-sm font-black text-white shadow-md shadow-teal-600/20 transition-transform duration-300 group-hover:rotate-3 group-hover:scale-105 animate-gradient">
        AV
      </span>
      <span className={`text-lg font-extrabold tracking-tight ${dark ? "text-white" : "text-slate-900"}`}>
        AVA <span className="bg-gradient-to-r from-teal-500 to-cyan-600 bg-clip-text text-transparent">OTP</span>
      </span>
    </Link>
  );
}

export async function SiteHeader() {
  let user = null;
  try {
    user = await getSessionUser();
  } catch {
    user = null;
  }
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/80 backdrop-blur-xl transition-all">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Brand />
        <nav className="hidden items-center gap-1 text-sm font-medium text-slate-600 md:flex">
          {[
            ["/services", "Services"],
            ["/pricing", "Pricing"],
            ["/docs", "Docs"],
            ["/announcements", "Updates"],
            ["/about", "About"],
            ["/contact", "Contact"],
          ].map(([href, label]) => (
            <Link
              key={href}
              href={href}
              className="rounded-lg px-3 py-1.5 transition-colors hover:bg-teal-50 hover:text-teal-700"
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <ShopHeaderButtons />
          {user ? (
            <>
              {isStaffRole(user.roleId) && (
                <Link href="/staff" className="btn-ghost btn-sm hidden sm:inline-flex">
                  Staff Console
                </Link>
              )}
              <Link href="/dashboard" className="btn-primary btn-sm">
                Dashboard
              </Link>
            </>
          ) : (
            <>
              <Link href="/login" className="btn-ghost btn-sm">
                Sign in
              </Link>
              <Link href="/login?mode=signup" className="btn-primary btn-sm">
                Get started
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="relative overflow-hidden border-t border-slate-800 bg-ink-950 text-slate-300">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(20,184,166,0.08),transparent_40%)]" />
      <div className="relative mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-4">
        <div>
          <Brand dark />
          <p className="mt-3 max-w-xs text-sm leading-6 text-slate-400">
            Universal OTP verification, bulk voice calling, and AI chatbot APIs built for developers by AVA IT.
          </p>
        </div>
        <div>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Services</h3>
          <ul className="space-y-2 text-sm">
            <li><Link href="/services/email_otp" className="transition hover:text-teal-300">Email OTP</Link></li>
            <li><Link href="/services/sms_otp" className="transition hover:text-teal-300">SMS OTP</Link></li>
            <li><Link href="/services/calling_otp" className="transition hover:text-teal-300">Calling OTP</Link></li>
            <li><Link href="/services/bulk_calling" className="transition hover:text-teal-300">Bulk Calling</Link></li>
            <li><Link href="/services/ai_chatbot" className="transition hover:text-teal-300">AI Chatbot API</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Company</h3>
          <ul className="space-y-2 text-sm">
            <li><Link href="/pricing" className="transition hover:text-teal-300">Pricing</Link></li>
            <li><Link href="/about" className="transition hover:text-teal-300">About AVA IT</Link></li>
            <li><Link href="/contact" className="transition hover:text-teal-300">Contact &amp; Support</Link></li>
            <li><Link href="/legal/terms" className="transition hover:text-teal-300">Terms of Service</Link></li>
            <li><Link href="/legal/privacy" className="transition hover:text-teal-300">Privacy Policy</Link></li>
            <li><Link href="/legal/refund" className="transition hover:text-teal-300">Refund Policy</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Developers</h3>
          <ul className="space-y-2 text-sm">
            <li><Link href="/docs" className="transition hover:text-teal-300">API Documentation</Link></li>
            <li><Link href="/announcements" className="transition hover:text-teal-300">Announcements</Link></li>
            <li><Link href="/login" className="transition hover:text-teal-300">Sign in with phone OTP</Link></li>
            <li><Link href="/dashboard/billing" className="transition hover:text-teal-300">Buy Packages</Link></li>
            <li><Link href="/dashboard/support" className="transition hover:text-teal-300">Support Center</Link></li>
          </ul>
        </div>
      </div>
      <div className="relative border-t border-slate-800/80">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:px-6">
          <p>© {new Date().getFullYear()} AVA IT. All rights reserved.</p>
          <p>Bangladesh-built infrastructure for global messaging.</p>
        </div>
      </div>
    </footer>
  );
}
