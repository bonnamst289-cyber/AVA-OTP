import Link from "next/link";
import { Mail, MessageSquare, Phone } from "lucide-react";
import { ContactForm } from "@/components/contact-form";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export const metadata = { title: "Contact" };

export default function ContactPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_1.2fr]">
        <div className="animate-fade-up">
          <p className="text-sm font-bold uppercase tracking-widest text-teal-700">Contact AVA IT</p>
          <h1 className="mt-2 text-4xl font-black tracking-tight text-slate-900 sm:text-5xl">Talk to our team</h1>
          <p className="mt-4 leading-7 text-slate-600">
            Questions about packages, enterprise volume, provider coverage or technical integration? Send us a message and we will
            get back to you.
          </p>
          <div className="mt-8 space-y-4">
            <div className="card flex items-start gap-3 p-4">
              <Mail className="mt-0.5 h-5 w-5 text-teal-700" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">Sales &amp; billing</h2>
                <p className="text-sm text-slate-600">Discuss volume pricing, packages and invoices.</p>
              </div>
            </div>
            <div className="card flex items-start gap-3 p-4">
              <MessageSquare className="mt-0.5 h-5 w-5 text-teal-700" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">Technical support</h2>
                <p className="text-sm text-slate-600">
                  Existing customers get faster help from the{" "}
                  <Link href="/dashboard/support" className="font-semibold text-teal-700 hover:underline">support center</Link>.
                </p>
              </div>
            </div>
            <div className="card flex items-start gap-3 p-4">
              <Phone className="mt-0.5 h-5 w-5 text-teal-700" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">Response times</h2>
                <p className="text-sm text-slate-600">Contact messages are reviewed by our support staff during business hours.</p>
              </div>
            </div>
          </div>
        </div>
        <ContactForm />
      </main>
      <SiteFooter />
    </div>
  );
}
