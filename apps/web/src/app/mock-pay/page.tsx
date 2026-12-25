"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { apiFetch, errorMessage } from "@/lib/client";

function MockPayContent() {
  const params = useSearchParams();
  const invoiceId = params.get("invoice_id");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(outcome: "approved" | "cancelled" | "failed") {
    setBusy(outcome);
    setError(null);
    try {
      const result = await apiFetch("/api/v1/payments/mock/verify", { method: "POST", body: { invoiceId, outcome } });
      if (typeof result.redirectTo === "string") {
        window.location.assign(result.redirectTo);
        return;
      }
      setError("Unexpected response from payment verification.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
      <div className="card w-full max-w-md p-7">
        <span className="badge bg-amber-50 text-amber-800 ring-1 ring-amber-200">Development mock gateway</span>
        <h1 className="mt-4 text-2xl font-extrabold text-slate-900">Simulate a payment</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          This page only works in development or test environments. Real production payments are verified through the configured
          gateway. No real money moves here.
        </p>
        {invoiceId ? (
          <div className="mt-4 rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-600">Invoice: {invoiceId}</div>
        ) : (
          <p className="mt-4 text-sm text-rose-600">Missing invoice reference.</p>
        )}
        {error && <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
        <div className="mt-6 grid gap-2">
          <button type="button" className="btn-primary" disabled={!invoiceId || busy !== null} onClick={() => void decide("approved")}>
            {busy === "approved" ? "Processing…" : "Approve payment"}
          </button>
          <button type="button" className="btn-ghost" disabled={!invoiceId || busy !== null} onClick={() => void decide("cancelled")}>
            {busy === "cancelled" ? "Processing…" : "Cancel payment"}
          </button>
          <button type="button" className="btn-ghost" disabled={!invoiceId || busy !== null} onClick={() => void decide("failed")}>
            {busy === "failed" ? "Processing…" : "Simulate failure"}
          </button>
        </div>
        <p className="mt-5 text-center text-xs text-slate-400">
          <Link href="/dashboard/billing" className="hover:underline">Return to billing</Link>
        </p>
      </div>
    </div>
  );
}

export default function MockPayPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-slate-100 text-sm text-slate-500">Loading payment simulator…</div>}>
      <MockPayContent />
    </Suspense>
  );
}
