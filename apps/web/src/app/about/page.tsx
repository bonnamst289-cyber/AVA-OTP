import Link from "next/link";
import { getSiteContent } from "@ava-otp/core";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export const dynamic = "force-dynamic";
export const metadata = { title: "About" };

export default async function AboutPage() {
  const page = await getSiteContent("about").catch(() => null);
  const heading = page?.title || "About AVA IT";
  const contentText = typeof page?.content?.body === "string" ? page.content.body : null;

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <div className="animate-fade-up">
          <p className="text-sm font-bold uppercase tracking-widest text-teal-700">Company</p>
          <h1 className="mt-2 text-4xl font-black tracking-tight text-slate-900 sm:text-5xl">{heading}</h1>
        </div>
        {contentText ? (
          <article className="prose-copy mt-6 whitespace-pre-line">{contentText}</article>
        ) : (
          <div className="prose-copy mt-6">
            <p>
              AVA IT builds practical communication infrastructure for businesses and developers. AVA OTP is our unified platform
              for one-time password verification across email, SMS and voice, bulk calling campaigns, and AI-powered customer
              chat.
            </p>
            <p>
              We focus on reliable delivery, transparent credit pricing and clear operational controls. Every integration is
              designed so teams can start small, test safely in development, and scale when they are ready.
            </p>
            <h2>What we value</h2>
            <ul>
              <li><strong>Accountability:</strong> every send and charge is logged, reservable and traceable.</li>
              <li><strong>Consent:</strong> bulk calling requires documented consent and quiet-hour controls.</li>
              <li><strong>Security:</strong> codes are hashed, API keys are stored securely and sessions are revocable.</li>
              <li><strong>Support:</strong> developer tickets are triaged, prioritised and escalated when needed.</li>
            </ul>
          </div>
        )}
        <div className="mt-8 flex gap-3">
          <Link href="/contact" className="btn-primary">Contact our team</Link>
          <Link href="/pricing" className="btn-ghost">View pricing</Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
