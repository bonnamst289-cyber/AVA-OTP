import Link from "next/link";
import {
  getCatalog,
  listCreditTransactions,
  listEntitlements,
  listInvoicesForUser,
  listPaymentsForUser,
  listSubscriptions,
  listUsageRecords,
} from "@ava-otp/core";
import { PackagePurchase } from "@/components/package-purchase";
import { requireUser } from "@/lib/session";
import { compactUuid, formatDate, formatMoney, formatNumber, StatusBadge, titleCase } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Billing & Packages" };

const SERVICE_LABELS: Record<string, string> = {
  email_otp: "Email OTP",
  sms_otp: "SMS OTP",
  calling_otp: "Calling OTP",
  bulk_calling: "Bulk Calling",
  ai_chatbot: "AI Chatbot",
};

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ payment?: string; package?: string }> }) {
  const user = await requireUser();
  const query = await searchParams;
  const [catalog, entitlements, subscriptions, payments, invoices, creditTxns, usage] = await Promise.all([
    getCatalog(),
    listEntitlements(user.id),
    listSubscriptions(user.id, { limit: 20 }),
    listPaymentsForUser(user.id, 25),
    listInvoicesForUser(user.id),
    listCreditTransactions(user.id, { limit: 12 }),
    listUsageRecords(user.id, { limit: 12 }),
  ]);

  const packages = catalog.flatMap((service) =>
    service.packages
      .filter((pkg) => pkg.isActive)
      .map((pkg) => ({
        id: pkg.id,
        serviceId: service.id,
        serviceName: service.nameEn,
        tier: pkg.tier,
        nameEn: pkg.nameEn,
        descriptionEn: pkg.descriptionEn,
        features: pkg.features,
        durations: pkg.durations.map((d) => ({
          id: d.id,
          durationMonths: d.durationMonths,
          price: d.price,
          currency: d.currency,
          credits: d.credits,
          purchasable: d.purchasable,
        })),
      })),
  );

  const payment = query.payment;
  const banner =
    payment === "success"
      ? { tone: "border-emerald-200 bg-emerald-50 text-emerald-800", text: "Payment verified. Your package is now active and credits have been added." }
      : payment === "failed" || payment === "cancelled" || payment === "verification_failed"
        ? { tone: "border-rose-200 bg-rose-50 text-rose-700", text: "The payment was not completed, so no package was activated. You can try again below." }
        : payment === "pending"
          ? { tone: "border-amber-200 bg-amber-50 text-amber-800", text: "Your payment is still pending with the gateway. Your package activates automatically once verified." }
          : null;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-700">Wallet &amp; subscriptions</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Billing &amp; packages</h1>
        <p className="mt-1 text-sm text-slate-600">Purchase packages, monitor credit balances, and review your payment history.</p>
      </div>

      {banner && <div className={`rounded-xl border px-4 py-3 text-sm ${banner.tone}`}>{banner.text}</div>}

      {!user.email && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          An email address is required before checkout. <Link href="/dashboard/account" className="font-semibold underline">Add it in Account settings</Link>.
        </div>
      )}

      <section>
        <h2 className="mb-3 text-base font-bold text-slate-900">Buy a package</h2>
        <PackagePurchase packages={packages} initialPackageId={query.package} />
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-base font-bold text-slate-900">Current balances</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {entitlements.map((entitlement) => (
            <div key={entitlement.serviceId} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between">
                <p className="font-bold text-slate-900">{SERVICE_LABELS[entitlement.serviceId] ?? titleCase(entitlement.serviceId)}</p>
                <StatusBadge status={entitlement.canUse ? "active" : entitlement.subscribed ? "past_due" : "inactive"} />
              </div>
              {entitlement.balance ? (
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-teal-50 p-2">
                    <dt className="text-teal-700">Available</dt>
                    <dd className="mt-0.5 text-lg font-extrabold text-teal-900">{formatNumber(entitlement.balance.creditsRemaining)}</dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2">
                    <dt className="text-slate-500">Reserved</dt>
                    <dd className="mt-0.5 text-lg font-extrabold text-slate-800">{formatNumber(entitlement.balance.creditsReserved)}</dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2">
                    <dt className="text-slate-500">Used</dt>
                    <dd className="mt-0.5 text-lg font-extrabold text-slate-800">{formatNumber(entitlement.balance.creditsUsed)}</dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-3 text-sm text-slate-500">No package purchased yet.</p>
              )}
              {entitlement.balance?.expiresAt && <p className="mt-2 text-xs text-slate-500">Credit balance expires {formatDate(entitlement.balance.expiresAt)}</p>}
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-4 text-base font-bold text-slate-900">Subscriptions</h2>
          <div className="table-wrap">
            <table className="table-base">
              <thead><tr><th>Service</th><th>Package</th><th>Status</th><th>Period</th></tr></thead>
              <tbody>
                {subscriptions.map((sub: any) => (
                  <tr key={sub.id}>
                    <td>{sub.service_name ?? SERVICE_LABELS[sub.service_id] ?? sub.service_id}</td>
                    <td>{sub.package_name} <span className="text-xs text-slate-500">· {sub.duration_months} mo</span></td>
                    <td><StatusBadge status={sub.status} /></td>
                    <td className="text-xs text-slate-500">{formatDate(sub.starts_at)} → {formatDate(sub.expires_at)}</td>
                  </tr>
                ))}
                {subscriptions.length === 0 && <tr><td colSpan={4} className="py-5 text-center text-slate-500">No subscriptions yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="mb-4 text-base font-bold text-slate-900">Payment history</h2>
          <div className="table-wrap">
            <table className="table-base">
              <thead><tr><th>Service</th><th>Amount</th><th>Provider</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                {payments.map((payment: any) => (
                  <tr key={payment.id}>
                    <td>{payment.service_name ?? payment.service_id}<span className="block text-xs text-slate-500">{payment.package_name} · {payment.duration_months} mo</span></td>
                    <td>{formatMoney(payment.amount, payment.currency)}</td>
                    <td className="capitalize">{payment.provider}</td>
                    <td><StatusBadge status={payment.status} /></td>
                    <td className="text-xs text-slate-500">{formatDate(payment.created_at, true)}</td>
                  </tr>
                ))}
                {payments.length === 0 && <tr><td colSpan={5} className="py-5 text-center text-slate-500">No payments recorded yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="mb-4 text-base font-bold text-slate-900">Invoices</h2>
          <div className="table-wrap">
            <table className="table-base">
              <thead><tr><th>Invoice</th><th>Amount</th><th>Status</th><th>Issued</th></tr></thead>
              <tbody>
                {invoices.map((invoice: any) => (
                  <tr key={invoice.id}>
                    <td className="font-mono text-xs">{invoice.invoice_number ?? compactUuid(invoice.id)}</td>
                    <td>{formatMoney(invoice.total ?? invoice.amount, invoice.currency ?? "BDT")}</td>
                    <td><StatusBadge status={invoice.status} /></td>
                    <td className="text-xs text-slate-500">{formatDate(invoice.created_at)}</td>
                  </tr>
                ))}
                {invoices.length === 0 && <tr><td colSpan={4} className="py-5 text-center text-slate-500">Invoices appear after a completed payment.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="mb-4 text-base font-bold text-slate-900">Recent credit activity</h2>
          <div className="table-wrap">
            <table className="table-base">
              <thead><tr><th>Type</th><th>Service</th><th>Amount</th><th>Balance after</th><th>Date</th></tr></thead>
              <tbody>
                {creditTxns.rows.map((tx: any) => (
                  <tr key={tx.id}>
                    <td className="capitalize">{titleCase(tx.type)}</td>
                    <td>{SERVICE_LABELS[tx.service_id] ?? tx.service_id}</td>
                    <td className={Number(tx.amount) < 0 ? "text-rose-600" : "text-emerald-700"}>{Number(tx.amount) > 0 ? "+" : ""}{formatNumber(tx.amount)}</td>
                    <td>{formatNumber(tx.balance_after)}</td>
                    <td className="text-xs text-slate-500">{formatDate(tx.created_at, true)}</td>
                  </tr>
                ))}
                {creditTxns.rows.length === 0 && <tr><td colSpan={5} className="py-5 text-center text-slate-500">No credit activity yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card p-5">
        <h2 className="mb-4 text-base font-bold text-slate-900">Recent usage</h2>
        <div className="table-wrap">
          <table className="table-base">
            <thead><tr><th>Service</th><th>Reference</th><th>Credits</th><th>Occurred</th></tr></thead>
            <tbody>
              {usage.rows.map((row: any) => (
                <tr key={row.id}>
                  <td>{SERVICE_LABELS[row.service_id] ?? row.service_id}</td>
                  <td className="text-xs">{titleCase(row.reference_type)} <span className="font-mono text-slate-400">{compactUuid(row.reference_id)}</span></td>
                  <td>{formatNumber(row.credits)}</td>
                  <td className="text-xs text-slate-500">{formatDate(row.occurred_at, true)}</td>
                </tr>
              ))}
              {usage.rows.length === 0 && <tr><td colSpan={4} className="py-5 text-center text-slate-500">No usage recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
