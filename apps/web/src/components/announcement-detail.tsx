import Link from "next/link";
import { notFound } from "next/navigation";
import { getAnnouncement } from "@ava-otp/core";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { formatDate } from "@/lib/format";

export async function AnnouncementDetail({ slug }: { slug: string }) {
  const item = await getAnnouncement(slug).catch((error) => {
    console.error("[announcement] load failed:", error instanceof Error ? error.message : error);
    return null;
  });
  if (!item) notFound();
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <Link href="/announcements" className="text-sm font-medium text-slate-500 hover:text-teal-700">← All announcements</Link>
        <div className="mt-5 flex items-center gap-2 text-xs text-slate-500">
          <span className="badge bg-teal-50 text-teal-700">{item.category || "update"}</span>
          <span>{formatDate(item.publishedAt ?? item.createdAt)}</span>
        </div>
        <h1 className="mt-3 text-3xl font-black tracking-tight text-slate-900">{item.title}</h1>
        {item.excerpt && <p className="mt-3 text-lg text-slate-600">{item.excerpt}</p>}
        <article className="prose-copy mt-8 whitespace-pre-line">{item.body}</article>
      </main>
      <SiteFooter />
    </div>
  );
}
