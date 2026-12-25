"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch } from "@/lib/client";

const NAV = [
  { href: "/dashboard", label: "Overview", icon: "◈" },
  { href: "/dashboard/projects", label: "Projects & Keys", icon: "◆" },
  { href: "/dashboard/otp", label: "OTP Testing", icon: "✉" },
  { href: "/dashboard/campaigns", label: "Bulk Calling", icon: "☎" },
  { href: "/dashboard/chatbot", label: "AI Chatbot", icon: "◎" },
  { href: "/dashboard/webhooks", label: "Webhooks", icon: "⇄" },
  { href: "/dashboard/billing", label: "Billing & Packages", icon: "▤" },
  { href: "/dashboard/support", label: "Support", icon: "✚" },
  { href: "/dashboard/account", label: "Account & Sessions", icon: "⚙" },
  { href: "/dashboard/api", label: "API Reference", icon: "⌘" },
];

const STAFF_NAV = [
  { href: "/staff", label: "Staff Overview" },
  { href: "/staff/support", label: "Support Queue" },
  { href: "/staff/users", label: "Developers & Staff" },
  { href: "/staff/finance", label: "Finance" },
  { href: "/staff/content", label: "Content & Site" },
  { href: "/staff/providers", label: "Providers" },
  { href: "/staff/settings", label: "Catalog & Health" },
];

export function DashboardNav({ isStaff }: { isStaff: boolean }) {
  const pathname = usePathname();
  const active = (href: string) => (href === "/dashboard" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  return (
    <nav className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
      {NAV.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
            active(item.href) ? "bg-teal-700 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          }`}
        >
          <span className="w-4 text-center text-xs opacity-80">{item.icon}</span>
          {item.label}
        </Link>
      ))}
      {isStaff && (
        <div className="mt-3 border-t border-slate-200 pt-3">
          <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Staff console</p>
          {STAFF_NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`flex shrink-0 items-center rounded-lg px-3 py-2 text-sm font-medium transition ${
                pathname === item.href ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}
    </nav>
  );
}

export function LogoutButton({ className = "btn-ghost btn-sm" }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await apiFetch("/api/v1/auth/logout", { method: "POST" });
        } catch {
          // Ignore network errors and still send the user to sign in.
        }
        router.replace("/login");
        router.refresh();
      }}
    >
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}
