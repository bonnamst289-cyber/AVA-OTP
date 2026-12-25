import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CheckCircle2, ShieldCheck } from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { formatMoney, formatNumber } from "@/lib/format";
import { loadCatalogSafe } from "@/lib/catalog-fallback";

export const dynamic = "force-dynamic";

export default async function ServiceDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { services, databaseConnected } = await loadCatalogSafe();
  const service = services.find((s) => s.id === slug) ?? null;
  if (!service) notFound();

  return (
    <div className="min-h-screen bg-grid-light">
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <Link href="/services" className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 transition hover:text-teal-700">
          ← All services
        </Link>

        <div className="animate-fade-up mt-4 max-w-3xl">
          <span className="badge bg-teal-50 text-teal-700 uppercase tracking-wider">{service.unitLabel}</span>
          <h1 className="mt-3 text-4xl font-black tracking-tight text-slate-900 sm:text-5xl">{service.nameEn}</h1>
          <p className="mt-4 text-lg leading-8 text-slate-600">{service.descriptionEn || service.taglineEn}</p>
        </div>

        {!databaseConnected && (
          <div className="animate-fade-up delay-1 mt-6 rounded-2xl border border-amber-200 bg-amber-50/90 px-5 py-3 text-sm text-amber-900">
            Configure MySQL in <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono">.env.local</code> and run{" "}
            <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono">npm run db:setup</code> +{" "}
            <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono">npm run db:packages</code> to activate live checkout.
          </div>
        )}

        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {service.packages.map((pkg, idx) => (
            <div
              key={pkg.id}
              className={`animate-fade-up delay-${idx + 1} card-hover flex flex-col p-6 ${
                pkg.tier === "premium" ? "border-teal-400/70 ring-2 ring-teal-500/25" : ""
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="badge bg-teal-50 capitalize text-teal-700">{pkg.tier}</span>
                {pkg.tier === "premium" && <span className="badge bg-gradient-to-r from-teal-600 to-cyan-600 text-white">Most popular</span>}
              </div>
              <h2 className="mt-3 text-xl font-bold text-slate-900">{pkg.nameEn}</h2>
              <p className="mt-1.5 text-sm leading-6 text-slate-600">{pkg.descriptionEn}</p>

              <div className="mt-5 space-y-2.5 border-y border-slate-100 py-4 text-sm">
                {pkg.durations.map((duration) => (
                  <div key={duration.id} className="flex items-center justify-between gap-3">
                    <span className="font-medium text-slate-600">
                      {duration.durationMonths} month{duration.durationMonths > 1 ? "s" : ""}
                    </span>
                    {duration.purchasable && duration.price !== null && duration.credits !== null ? (
                      <span className="text-right">
                        <span className="font-bold text-slate-900">{formatMoney(duration.price, duration.currency)}</span>
                        <span className="block text-xs text-slate-500">{formatNumber(duration.credits)} credits</span>
                      </span>
                    ) : (
                      <span className="badge bg-slate-100 text-slate-500">Config required</span>
                    )}
                  </div>
                ))}
              </div>

              <ul className="mt-4 flex-1 space-y-2 text-sm text-slate-600">
                {pkg.features.map((feature) => (
                  <li key={feature} className="flex gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>

              <Link
                href={`/dashboard/billing?package=${encodeURIComponent(pkg.id)}`}
                className={`mt-6 w-full ${pkg.tier === "premium" ? "btn-primary" : "btn-dark"}`}
              >
                {pkg.durations.some((d) => d.purchasable) ? `Buy ${service.nameEn}` : "Open Billing & Packages"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ))}
        </div>

        <div className="animate-fade-up delay-4 card mt-12 flex flex-wrap items-center justify-between gap-4 p-6">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-6 w-6 text-teal-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Independent billing &amp; verified activation</h2>
              <p className="text-sm text-slate-600">
                Credits belong only to <strong>{service.nameEn}</strong>. Packages activate strictly after server-side payment verification.
              </p>
            </div>
          </div>
          <Link href="/dashboard/billing" className="btn-primary btn-sm">
            Buy in Dashboard <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
