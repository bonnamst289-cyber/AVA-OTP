import Link from "next/link";
import { listAnnouncements } from "@ava-otp/core";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Announcements" };

export default async function AnnouncementsPage() {
  let items: Awaited<ReturnType<typeof listAnnouncements>> = [];
  try {
    items = await listAnnouncements({ limit: 50 });
  } catch (error) {
    console.error("[announcements] load failed:", error instanceof Error ? error.message : error);
  }
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <p className="text-sm font-bold uppercase tracking-widest text-teal-700">Platform updates</p>
        <h1 className="mt-2 text-4xl font-black tracking-tight text-slate-900">Announcements</h1>
        <p className="mt-4 text-slate-600">Product releases, maintenance windows and provider updates from AVA IT.</p>
        <div className="mt-10 space-y-4">
          {items.map((item) => (
            <Link key={item.id} href={`/announcements/${item.slug}`} className="card block p-6 transition hover:border-teal-300">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="badge bg-teal-50 text-teal-700">{item.category || "update"}</span>
                <span>{formatDate(item.publishedAt ?? item.createdAt)}</span>
              </div>
              <h2 className="mt-2 text-xl font-bold text-slate-900">{item.title}</h2>
              <p className="mt-2 line-clamp-3 text-sm leading-6 text-slate-600">{item.excerpt || item.body}</p>
            </Link>
          ))}
          {items.length === 0 && <div className="card p-8 text-sm text-slate-600">No announcements have been published yet.</div>}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
