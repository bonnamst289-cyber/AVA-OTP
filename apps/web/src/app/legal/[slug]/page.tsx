import Link from "next/link";
import { notFound } from "next/navigation";
import { getSiteContent } from "@ava-otp/core";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export const dynamic = "force-dynamic";

const FALLBACK: Record<string, { title: string; body: string }> = {
  terms: {
    title: "Terms of Service",
    body: "These terms govern your use of the AVA OTP platform operated by AVA IT.\n\nYou must provide accurate account information and keep your API keys and login credentials secure. You are responsible for all activity under your account.\n\nOTP and messaging services may be used only for lawful, consent-based communications. Bulk calling campaigns require documented consent and must respect quiet hours and do-not-contact requests. Abuse, fraud or spam may result in suspension.\n\nCredits are prepaid and consumed according to the published package terms. Purchases are activated only after the payment gateway has been verified server-side. Refunds are considered case by case and, where approved, are recorded against the original payment.\n\nThe platform is provided on an as-available basis. AVA IT is not liable for indirect or consequential losses. We may update these terms and will publish material changes on this page.",
  },
  privacy: {
    title: "Privacy Policy",
    body: "AVA IT collects the information needed to operate your AVA OTP account: your phone number, optional name and email, company details you choose to provide, login session metadata, and activity needed for security, billing and support.\n\nWe use this information to authenticate you, deliver OTP codes, process payments, provide support, prevent fraud and improve reliability. We do not sell personal information.\n\nPayment information is handled by the payment gateway. AVA OTP stores transaction references and statuses, not full card details. Verification codes are stored as hashes rather than plaintext.\n\nData is retained as needed for the service and legal obligations. You may update your profile in Account settings or contact support for data requests. Administrative actions are logged for audit and security purposes.",
  },
  "refund-policy": {
    title: "Refund Policy",
    body: "Because credits and package access are delivered digitally, purchases are generally non-refundable once activated. If a billing error, duplicate charge or service failure occurs, contact support with the payment reference.\n\nApproved refunds are recorded by our finance team against the original completed payment and processed through the original payment method where possible. Gateway processing times may vary.",
  },
};

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const fallback = FALLBACK[slug];
  const page = await getSiteContent(`legal/${slug}`).catch(() => null);
  if (!fallback && !page) notFound();
  const title = page?.title || fallback?.title || "Legal";
  const body = (typeof page?.content?.body === "string" && page.content.body) || fallback?.body || "";
  const updatedAt = page?.updatedAt;

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <p className="text-sm font-bold uppercase tracking-widest text-teal-700">Legal</p>
        <h1 className="mt-2 text-4xl font-black tracking-tight text-slate-900">{title}</h1>
        <article className="prose-copy mt-6 whitespace-pre-line">{body}</article>
        <div className="mt-10 flex flex-wrap gap-4 text-sm font-semibold text-teal-700">
          <Link href="/legal/terms" className="hover:underline">Terms of Service</Link>
          <Link href="/legal/privacy" className="hover:underline">Privacy Policy</Link>
          <Link href="/legal/refund-policy" className="hover:underline">Refund Policy</Link>
        </div>
        {updatedAt && <p className="mt-6 text-xs text-slate-400">Last updated by AVA IT administration.</p>}
      </main>
      <SiteFooter />
    </div>
  );
}
