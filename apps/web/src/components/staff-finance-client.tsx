"use client";

import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatDate, formatMoney } from "@/lib/format";

export function StaffFinanceClient({
  initialSummary,
  initialInvoices,
  initialRefunds,
  initialExpenses,
  expenseCategories,
  canManage,
}: {
  initialSummary: any;
  initialInvoices: any[];
  initialRefunds: any[];
  initialExpenses: any[];
  expenseCategories: readonly string[];
  canManage: boolean;
}) {
  const [summary, setSummary] = useState(initialSummary);
  const [invoices, setInvoices] = useState(initialInvoices);
  const [refunds, setRefunds] = useState(initialRefunds);
  const [expenses, setExpenses] = useState(initialExpenses);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expenseForm, setExpenseForm] = useState({ category: expenseCategories[0] ?? "sms_provider", amount: "", currency: "BDT", provider: "", description: "" });
  const [refundForm, setRefundForm] = useState({ paymentId: "", amount: "", reason: "" });

  async function refresh() {
    const res = await apiFetch<any>("/api/v1/staff/finance/summary");
    setSummary(res.summary);
    setInvoices(res.invoices.rows ?? res.invoices);
    setRefunds(res.refunds.rows ?? res.refunds);
    setExpenses(res.expenses.rows ?? res.expenses);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">Finance &amp; Reconciliation</p>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">Revenue, Expenses &amp; Refunds</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {(["payments", "invoices", "refunds", "expenses", "subscriptions", "usage"] as const).map((r) => (
            <a
              key={r}
              href={`/api/v1/staff/finance/export?report=${r}`}
              className="btn btn-sm border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
            >
              Export {r} CSV
            </a>
          ))}
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Gross Revenue" value={formatMoney(summary?.totals?.grossRevenue ?? summary?.revenue ?? 0, "BDT")} />
        <Metric label="Refunds Processed" value={formatMoney(summary?.totals?.refunds ?? summary?.refunds ?? 0, "BDT")} />
        <Metric label="Expenses" value={formatMoney(summary?.totals?.expenses ?? summary?.expenses ?? 0, "BDT")} />
        <Metric label="Net Estimate" value={formatMoney(summary?.totals?.netProfit ?? summary?.net ?? 0, "BDT")} />
      </div>

      {canManage && (
        <div className="grid gap-4 lg:grid-cols-2">
          <form
            className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1725] p-5"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy("expense");
              setError(null);
              setNotice(null);
              try {
                await apiFetch("/api/v1/staff/finance/expenses", {
                  method: "POST",
                  body: { ...expenseForm, amount: Number(expenseForm.amount) },
                });
                setExpenseForm({ ...expenseForm, amount: "", provider: "", description: "" });
                await refresh();
                setNotice("Expense recorded.");
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(null);
              }
            }}
          >
            <h2 className="text-base font-bold text-white">Record Expense</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              <select className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-sm text-white" value={expenseForm.category} onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}>
                {expenseCategories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <input required type="number" step="0.01" min="0.01" placeholder="Amount" className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-sm text-white" value={expenseForm.amount} onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })} />
              <input placeholder="Provider (optional)" className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-sm text-white" value={expenseForm.provider} onChange={(e) => setExpenseForm({ ...expenseForm, provider: e.target.value })} />
              <input placeholder="Description" className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-sm text-white" value={expenseForm.description} onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })} />
            </div>
            <button type="submit" disabled={busy === "expense"} className="btn btn-sm bg-teal-500 text-[#071019] hover:bg-teal-400">
              Record Expense
            </button>
          </form>

          <form
            className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1725] p-5"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy("refund");
              setError(null);
              setNotice(null);
              try {
                await apiFetch("/api/v1/staff/finance/refunds", {
                  method: "POST",
                  body: { ...refundForm, amount: Number(refundForm.amount) },
                });
                setRefundForm({ paymentId: "", amount: "", reason: "" });
                await refresh();
                setNotice("Refund record created.");
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(null);
              }
            }}
          >
            <h2 className="text-base font-bold text-white">Create Refund</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              <input required placeholder="Payment Transaction ID" className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-sm text-white" value={refundForm.paymentId} onChange={(e) => setRefundForm({ ...refundForm, paymentId: e.target.value })} />
              <input required type="number" step="0.01" min="0.01" placeholder="Amount" className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-sm text-white" value={refundForm.amount} onChange={(e) => setRefundForm({ ...refundForm, amount: e.target.value })} />
              <input required placeholder="Reason" className="rounded-lg border border-white/15 bg-[#12233a] px-3 py-2 text-sm text-white sm:col-span-2" value={refundForm.reason} onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })} />
            </div>
            <button type="submit" disabled={busy === "refund"} className="btn btn-sm bg-amber-400 text-[#071019] hover:bg-amber-300">
              Issue Refund
            </button>
          </form>
        </div>
      )}

      <section className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
        <h2 className="text-base font-bold text-white">Recent Invoices ({invoices.length})</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 uppercase text-slate-400">
                <th className="py-2 pr-3">Invoice</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Issued</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-2 pr-3 font-mono text-teal-300">{inv.invoiceNumber || inv.invoice_number || inv.id}</td>
                  <td className="py-2 pr-3 text-white">{formatMoney(inv.amount, inv.currency || "BDT")}</td>
                  <td className="py-2 pr-3 text-slate-300">{inv.status}</td>
                  <td className="py-2 text-slate-400">{formatDate(inv.issuedAt || inv.issued_at || inv.created_at)}</td>
                </tr>
              ))}
              {invoices.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-slate-400">No invoices yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
          <h2 className="text-base font-bold text-white">Refunds ({refunds.length})</h2>
          <div className="mt-3 space-y-2 text-xs">
            {refunds.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-xl border border-white/10 bg-[#12233a]/50 px-3 py-2">
                <div>
                  <p className="font-semibold text-white">{formatMoney(r.amount, r.currency || "BDT")} · {r.status}</p>
                  <p className="text-slate-400">{r.reason}</p>
                </div>
                <span className="text-slate-400">{formatDate(r.createdAt || r.created_at)}</span>
              </div>
            ))}
            {refunds.length === 0 && <p className="text-slate-400">No refunds recorded.</p>}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#0b1725] p-5">
          <h2 className="text-base font-bold text-white">Expenses ({expenses.length})</h2>
          <div className="mt-3 space-y-2 text-xs">
            {expenses.map((ex) => (
              <div key={ex.id} className="flex items-center justify-between rounded-xl border border-white/10 bg-[#12233a]/50 px-3 py-2">
                <div>
                  <p className="font-semibold text-white">{formatMoney(ex.amount, ex.currency || "BDT")} · {ex.category}</p>
                  <p className="text-slate-400">{ex.description || ex.provider || "—"}</p>
                </div>
                <span className="text-slate-400">{formatDate(ex.incurredAt || ex.incurred_at || ex.created_at)}</span>
              </div>
            ))}
            {expenses.length === 0 && <p className="text-slate-400">No expenses recorded.</p>}
          </div>
        </section>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#0b1725] p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-1.5 text-xl font-extrabold text-white">{value}</p>
    </div>
  );
}
