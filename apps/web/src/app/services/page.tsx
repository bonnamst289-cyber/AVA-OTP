import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { ServicesShowcase } from "@/components/services-showcase";
import { loadCatalogSafe } from "@/lib/catalog-fallback";

export const dynamic = "force-dynamic";
export const metadata = { title: "Services" };

export default async function ServicesPage() {
  const { services, databaseConnected } = await loadCatalogSafe();

  return (
    <div className="min-h-screen bg-grid-light">
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="animate-fade-up max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-teal-700">
            <Sparkles className="h-3.5 w-3.5" /> 5 Independent Services
          </span>
          <h1 className="mt-4 text-4xl font-black tracking-tight text-slate-900 sm:text-5xl">
            Every channel, its own credit wallet.
          </h1>
          <p className="mt-4 text-lg leading-8 text-slate-600">
            Buy Email OTP, SMS OTP, Calling OTP, Bulk Calling, or AI Chatbot API independently. Credits never mix across
            services and subscriptions renew manually.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/dashboard/billing" className="btn-primary">
              Go to Billing &amp; Buy <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/docs" className="btn-ghost">
              Read API Docs
            </Link>
          </div>
        </div>

        <div className="mt-12">
          <ServicesShowcase services={services} databaseConnected={databaseConnected} />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
