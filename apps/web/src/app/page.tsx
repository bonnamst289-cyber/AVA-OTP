import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Code2,
  Mail,
  Megaphone,
  MessageSquare,
  PhoneCall,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { listAnnouncements } from "@ava-otp/core";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { formatDate } from "@/lib/format";
import { loadCatalogSafe } from "@/lib/catalog-fallback";
import { ServicesShowcase } from "@/components/services-showcase";

export const dynamic = "force-dynamic";

function ServiceIcon({ id, className }: { id: string; className?: string }) {
  if (id === "sms_otp") return <MessageSquare className={className} />;
  if (id === "calling_otp") return <PhoneCall className={className} />;
  if (id === "bulk_calling") return <Megaphone className={className} />;
  if (id === "ai_chatbot") return <Bot className={className} />;
  return <Mail className={className} />;
}

export default async function HomePage() {
  const [{ services, databaseConnected }, announcements] = await Promise.all([
    loadCatalogSafe(),
    listAnnouncements({ limit: 3 }).catch(() => []),
  ]);

  return (
    <div className="min-h-screen bg-[#f6f8fb]">
      <SiteHeader />

      {/* HERO */}
      <section className="relative overflow-hidden bg-ink-950 bg-grid-dark text-white">
        <div className="animate-pulse-glow pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-teal-500/30 blur-3xl" />
        <div className="animate-pulse-glow pointer-events-none absolute -bottom-24 -left-24 h-96 w-96 rounded-full bg-cyan-500/20 blur-3xl" />

        <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:py-28">
          <div className="animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-400/10 px-3.5 py-1 text-xs font-semibold text-teal-200">
              <Sparkles className="h-3.5 w-3.5" /> AVA IT developer infrastructure
            </span>
            <h1 className="mt-6 max-w-2xl text-4xl font-black leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
              One platform for{" "}
              <span className="bg-gradient-to-r from-teal-300 via-cyan-300 to-teal-400 bg-clip-text text-transparent">
                OTP, calling &amp; AI chat.
              </span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-slate-300">
              Launch Email OTP, SMS OTP, Calling OTP, Bulk Voice Campaigns, and bilingual AI Chatbots — each with its own
              independent subscription, balance, logs, and API keys.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/services" className="btn-primary px-6 py-3 text-base">
                Browse &amp; Buy Services <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/docs"
                className="btn inline-flex border border-white/20 bg-white/5 px-6 py-3 text-base text-white hover:bg-white/10"
              >
                <Code2 className="h-4 w-4" /> API Docs
              </Link>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-300">
              {["Passwordless +880 Phone OTP", "5 Independent Credit Wallets", "Manual Renewal Only"].map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-teal-400" /> {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="animate-fade-up delay-2 animate-float-slow rounded-3xl border border-white/10 bg-white/[0.04] p-6 shadow-2xl shadow-black/40 backdrop-blur-xl">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-mono">POST /api/v1/otp/send</span>
              <span className="flex gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
              </span>
            </div>
            <pre className="mt-4 overflow-x-auto rounded-2xl border border-white/5 bg-black/50 p-4 font-mono text-[12px] leading-6 text-teal-100">
{`curl -X POST https://otp.avahost.casa/api/v1/otp/send \\
  -H "Authorization: Bearer ava_sec_..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "serviceId": "sms_otp",
    "recipient": "+8801712345678",
    "purpose": "Login verification"
  }'`}
            </pre>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {[
                { icon: ShieldCheck, label: "Hashed OTP storage", value: "Zero plaintext codes" },
                { icon: Zap, label: "Queue-backed delivery", value: "Retries + idempotency" },
                { icon: Megaphone, label: "Consent-first calling", value: "Quiet hours & DND" },
                { icon: Bot, label: "AI chatbot API", value: "Widget + REST + FAQ" },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 transition hover:border-teal-400/30 hover:bg-white/[0.07]"
                >
                  <item.icon className="h-5 w-5 text-teal-300" />
                  <p className="mt-2 text-sm font-semibold text-white">{item.label}</p>
                  <p className="text-xs text-slate-400">{item.value}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 5 SERVICES STRIP */}
      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <div className="animate-fade-up mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-sm font-bold uppercase tracking-widest text-teal-700">Five independent services</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight text-slate-900 sm:text-4xl">
              Buy only the channels you need.
            </h2>
          </div>
          <Link href="/pricing" className="btn-ghost">
            Compare all 60 options <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {services.map((service, i) => (
            <Link
              key={service.id}
              href={`/services/${service.id}`}
              className={`animate-fade-up delay-${Math.min(5, i + 1)} card-hover group flex flex-col p-6`}
            >
              <div className="flex items-start justify-between">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-600 text-white shadow-md shadow-teal-600/20 transition-transform duration-300 group-hover:scale-110">
                  <ServiceIcon id={service.id} className="h-6 w-6" />
                </span>
                <span className="badge bg-teal-50 text-teal-700">{service.packages.length} tiers</span>
              </div>
              <h3 className="mt-5 text-xl font-bold text-slate-900 transition-colors group-hover:text-teal-700">
                {service.nameEn}
              </h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-slate-600">{service.taglineEn}</p>
              <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-sm font-semibold text-teal-700">
                <span>View &amp; buy packages</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* INTERACTIVE PACKAGES */}
      <section className="border-y border-slate-200/80 bg-white/80 py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="animate-fade-up mb-10 max-w-2xl">
            <p className="text-sm font-bold uppercase tracking-widest text-teal-700">Interactive Catalog</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight text-slate-900 sm:text-4xl">
              Explore tiers &amp; durations.
            </h2>
            <p className="mt-3 text-slate-600">
              Filter by Email OTP, SMS OTP, Calling OTP, Bulk Calling, or AI Chatbot API and switch between 1, 3, 6, and 12 months.
            </p>
          </div>
          <ServicesShowcase services={services} databaseConnected={databaseConnected} />
        </div>
      </section>

      {/* ANNOUNCEMENTS */}
      {announcements.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
          <div className="mb-8 flex items-end justify-between">
            <div>
              <p className="text-sm font-bold uppercase tracking-widest text-teal-700">Updates</p>
              <h2 className="mt-2 text-3xl font-black tracking-tight text-slate-900">Latest announcements</h2>
            </div>
            <Link href="/announcements" className="text-sm font-semibold text-teal-700 hover:underline">
              All updates →
            </Link>
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            {announcements.map((item) => (
              <Link key={item.id} href={`/announcements/${item.slug}`} className="card-hover p-6">
                <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">{item.category}</p>
                <h3 className="mt-2 text-lg font-bold text-slate-900">{item.title}</h3>
                <p className="mt-2 line-clamp-3 text-sm leading-6 text-slate-600">{item.excerpt}</p>
                <p className="mt-4 text-xs text-slate-400">{formatDate(item.publishedAt)}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* CTA */}
      <section className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-[#0b1725] to-teal-950 p-10 text-white shadow-xl sm:p-14">
          <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-teal-400/20 blur-3xl" />
          <div className="relative flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
            <div className="max-w-xl">
              <h2 className="text-3xl font-black tracking-tight sm:text-4xl">Ready to ship verified communication?</h2>
              <p className="mt-3 text-slate-300">
                Sign in with your mobile number (+880) or Google account and configure your first project in minutes.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/login?mode=signup" className="btn-primary px-6 py-3 text-base">
                Create account <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/contact" className="btn border border-white/20 bg-white/10 px-6 py-3 text-base text-white hover:bg-white/20">
                Talk to sales
              </Link>
            </div>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
