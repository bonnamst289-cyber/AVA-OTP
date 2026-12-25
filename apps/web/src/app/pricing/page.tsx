import { listFaqs } from "@ava-otp/core";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { ServicesShowcase } from "@/components/services-showcase";
import { loadCatalogSafe } from "@/lib/catalog-fallback";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pricing" };

export default async function PricingPage() {
  const [{ services, databaseConnected }, faqs] = await Promise.all([
    loadCatalogSafe(),
    listFaqs({ language: "en" }).catch(() => []),
  ]);

  return (
    <div className="min-h-screen bg-grid-light">
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="animate-fade-up mx-auto max-w-3xl text-center">
          <p className="text-sm font-bold uppercase tracking-widest text-teal-700">Pricing</p>
          <h1 className="mt-2 text-4xl font-black tracking-tight text-slate-900 sm:text-5xl">
            Simple, independent packages for every service.
          </h1>
          <p className="mt-4 text-lg text-slate-600">
            5 services · 3 tiers each · 4 durations (1m / 3m / 6m / 1y). All live pricing is controlled by Super Admin in MySQL.
          </p>
        </div>

        <div className="mt-12">
          <ServicesShowcase services={services} databaseConnected={databaseConnected} />
        </div>

        {faqs.length > 0 && (
          <section className="animate-fade-up delay-3 mt-20">
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">Frequently asked questions</h2>
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              {faqs.map((faq) => (
                <div key={faq.id} className="card-hover p-5">
                  <h3 className="font-bold text-slate-900">{faq.question}</h3>
                  <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-600">{faq.answer}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
