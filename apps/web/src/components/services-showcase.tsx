"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Heart,
  Mail,
  Megaphone,
  MessageSquare,
  PhoneCall,
  ShoppingCart,
  Sparkles,
} from "lucide-react";
import type { CatalogService } from "@ava-otp/core";
import { formatMoney, formatNumber } from "@/lib/format";
import { useShop } from "@/components/shop-context";

const DURATION_LABELS: Record<number, string> = {
  1: "1 Month",
  3: "3 Months",
  6: "6 Months",
  12: "1 Year",
};

function ServiceIcon({ serviceId, className = "h-5 w-5" }: { serviceId: string; className?: string }) {
  if (serviceId === "sms_otp") return <MessageSquare className={className} />;
  if (serviceId === "calling_otp") return <PhoneCall className={className} />;
  if (serviceId === "bulk_calling") return <Megaphone className={className} />;
  if (serviceId === "ai_chatbot") return <Bot className={className} />;
  return <Mail className={className} />;
}

export function ServicesShowcase({
  services,
  databaseConnected,
  showFilters = true,
}: {
  services: CatalogService[];
  databaseConnected: boolean;
  showFilters?: boolean;
}) {
  const { addToCart, toggleWishlist, isWishlisted } = useShop();
  const [selectedService, setSelectedService] = useState<string>("all");
  const [selectedDuration, setSelectedDuration] = useState<number>(1);

  const visibleServices = selectedService === "all" ? services : services.filter((s) => s.id === selectedService);

  return (
    <div className="space-y-8">
      {!databaseConnected && (
        <div className="animate-fade-up flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200/80 bg-white/80 px-5 py-3.5 text-xs text-slate-700 shadow-sm backdrop-blur">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
            <span>
              Showing <strong>reference commercial pricing</strong> (MySQL not connected yet). Add to cart or wishlist now; live checkout activates after{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px]">npm run db:setup</code> &amp;{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px]">npm run db:packages</code>.
            </span>
          </div>
          <Link href="/dashboard/billing" className="font-bold text-teal-700 hover:underline">
            Billing Dashboard →
          </Link>
        </div>
      )}

      {showFilters && (
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white/85 p-4 shadow-sm backdrop-blur-xl md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedService("all")}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-200 ${
                selectedService === "all"
                  ? "bg-slate-900 text-white shadow-md shadow-slate-900/15"
                  : "bg-slate-100/90 text-slate-600 hover:-translate-y-0.5 hover:bg-slate-200"
              }`}
            >
              All 5 Services
            </button>
            {services.map((svc) => (
              <button
                key={svc.id}
                type="button"
                onClick={() => setSelectedService(svc.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-200 ${
                  selectedService === svc.id
                    ? "bg-gradient-to-r from-teal-600 to-cyan-600 text-white shadow-md shadow-teal-600/25"
                    : "bg-slate-100/90 text-slate-600 hover:-translate-y-0.5 hover:bg-teal-50 hover:text-teal-700"
                }`}
              >
                <ServiceIcon serviceId={svc.id} className="h-3.5 w-3.5" />
                {svc.nameEn}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {[1, 3, 6, 12].map((months) => (
              <button
                key={months}
                type="button"
                onClick={() => setSelectedDuration(months)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-200 ${
                  selectedDuration === months
                    ? "bg-white text-teal-700 shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {DURATION_LABELS[months]}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-12">
        {visibleServices.map((service, svcIdx) => (
          <section key={service.id} className={`animate-fade-up delay-${Math.min(5, svcIdx + 1)}`}>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-teal-500 via-cyan-500 to-teal-600 text-white shadow-lg shadow-teal-600/25 animate-gradient">
                  <ServiceIcon serviceId={service.id} className="h-6 w-6" />
                </span>
                <div>
                  <h2 className="text-2xl font-black tracking-tight text-slate-900">{service.nameEn}</h2>
                  <p className="text-sm text-slate-500">{service.taglineEn || service.descriptionEn}</p>
                </div>
              </div>
              <Link
                href={`/services/${service.id}`}
                className="text-sm font-semibold text-teal-700 transition hover:translate-x-0.5 hover:text-teal-800"
              >
                Full service details →
              </Link>
            </div>

            <div className="grid gap-5 lg:grid-cols-3">
              {service.packages.map((pkg) => {
                const activeDuration =
                  pkg.durations.find((d) => d.durationMonths === selectedDuration) ?? pkg.durations[0];
                const isPopular = pkg.tier === "premium";
                const price = activeDuration?.price ?? null;
                const credits = activeDuration?.credits ?? null;
                const currency = activeDuration?.currency ?? (service.id === "ai_chatbot" ? "USD" : "BDT");
                const unitRate = price !== null && credits !== null && credits > 0 ? price / credits : null;
                const itemPayload =
                  activeDuration && price !== null && credits !== null
                    ? {
                        id: activeDuration.id,
                        serviceId: service.id,
                        serviceName: service.nameEn,
                        packageId: pkg.id,
                        packageName: pkg.nameEn,
                        tier: pkg.tier,
                        durationMonths: activeDuration.durationMonths,
                        price,
                        currency,
                        credits,
                        unitLabel: service.unitLabel,
                      }
                    : null;
                const saved = itemPayload ? isWishlisted(itemPayload.id) : false;

                return (
                  <div
                    key={pkg.id}
                    className={`group relative flex flex-col overflow-hidden rounded-3xl border bg-white/95 p-6 shadow-sm backdrop-blur transition-all duration-300 hover:-translate-y-1.5 hover:shadow-2xl hover:shadow-teal-900/10 ${
                      isPopular
                        ? "border-teal-400/80 ring-2 ring-teal-500/20 hover:border-teal-500"
                        : "border-slate-200/90 hover:border-teal-300"
                    }`}
                  >
                    <div className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full bg-gradient-to-br from-teal-400/10 to-cyan-400/10 blur-2xl transition-opacity duration-300 group-hover:opacity-100" />

                    <div className="relative flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="badge bg-teal-50 capitalize text-teal-700">{pkg.tier}</span>
                        {isPopular && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-teal-600 to-cyan-600 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm">
                            <Sparkles className="h-3 w-3" /> Popular
                          </span>
                        )}
                      </div>

                      {itemPayload && (
                        <button
                          type="button"
                          onClick={() => toggleWishlist(itemPayload)}
                          className={`grid h-9 w-9 place-items-center rounded-xl border transition-all duration-200 hover:scale-110 active:scale-95 ${
                            saved
                              ? "border-rose-200 bg-rose-50 text-rose-500"
                              : "border-slate-200 bg-white text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-500"
                          }`}
                          aria-label={saved ? "Remove from wishlist" : "Add to wishlist"}
                          title={saved ? "Saved in wishlist" : "Save to wishlist"}
                        >
                          <Heart className={`h-4 w-4 transition-transform ${saved ? "fill-rose-500 scale-110" : ""}`} />
                        </button>
                      )}
                    </div>

                    <h3 className="mt-3 text-xl font-extrabold text-slate-900 transition-colors group-hover:text-teal-700">
                      {pkg.nameEn}
                    </h3>

                    <div className="mt-4 rounded-2xl border border-slate-100 bg-gradient-to-br from-slate-50 to-teal-50/30 p-4">
                      {price !== null && credits !== null ? (
                        <div>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-3xl font-black tracking-tight text-slate-900">
                              {formatMoney(price, currency)}
                            </span>
                            <span className="text-xs font-medium text-slate-500">
                              / {DURATION_LABELS[activeDuration?.durationMonths ?? 1]}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-teal-700">
                              {formatNumber(credits)} {service.unitLabel}
                            </span>
                            {unitRate !== null && (
                              <span className="rounded-full bg-white px-2 py-0.5 font-semibold text-slate-600 shadow-sm ring-1 ring-slate-200/70">
                                {currency} {unitRate.toFixed(2)} / unit
                              </span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm font-bold text-slate-700">Configuration required</p>
                      )}
                    </div>

                    <ul className="mt-5 flex-1 space-y-2 text-sm text-slate-600">
                      {pkg.features.map((feature) => (
                        <li key={feature} className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="mt-6 flex gap-2">
                      {itemPayload && (
                        <button
                          type="button"
                          onClick={() => addToCart(itemPayload)}
                          className="btn-ghost flex-1"
                        >
                          <ShoppingCart className="h-4 w-4" /> Add to Cart
                        </button>
                      )}
                      <Link
                        href={`/dashboard/billing?package=${encodeURIComponent(pkg.id)}&duration=${encodeURIComponent(activeDuration?.id ?? "")}`}
                        className={`flex-1 ${isPopular ? "btn-primary" : "btn-dark"}`}
                      >
                        Buy Now <ArrowRight className="h-4 w-4" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
