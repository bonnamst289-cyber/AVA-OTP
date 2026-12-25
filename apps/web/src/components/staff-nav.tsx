"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/staff", label: "Overview", icon: "◈" },
  { href: "/staff/users", label: "Developers & Staff", icon: "●" },
  { href: "/staff/support", label: "Support Queue", icon: "✚" },
  { href: "/staff/finance", label: "Finance & Reports", icon: "৳" },
  { href: "/staff/providers", label: "Providers", icon: "⇄" },
  { href: "/staff/content", label: "Content & Site", icon: "▤" },
  { href: "/staff/settings", label: "Catalog, Queue & Audit", icon: "⚙" },
];

export function StaffNav() {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
      {LINKS.map((item) => {
        const active = item.href === "/staff" ? pathname === item.href : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
              active
                ? "bg-teal-500/20 text-teal-200 ring-1 ring-teal-400/30"
                : "text-slate-300 hover:bg-white/5 hover:text-white"
            }`}
          >
            <span className="w-4 text-center text-xs opacity-80">{item.icon}</span>
            {item.label}
          </Link>
        );
      })}
      <div className="mt-3 border-t border-white/10 pt-3">
        <Link
          href="/dashboard"
          className="flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-400 hover:bg-white/5 hover:text-white"
        >
          ← Developer Dashboard
        </Link>
      </div>
    </nav>
  );
}
