"use client";

import { useMemo, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatMoney, formatNumber } from "@/lib/format";

interface DurationOption {
  id: string;
  durationMonths: number;
  price: number | null;
  currency: string;
  credits: number | null;
  purchasable: boolean;
}

interface PackageOption {
  id: string;
  serviceId: string;
  serviceName: string;
  tier: string;
  nameEn: string;
  descriptionEn: string | null;
  features: string[];
  durations: DurationOption[];
}

export function PackagePurchase({ packages, initialPackageId }: { packages: PackageOption[]; initialPackageId?: string }) {
  const initial = useMemo(() => {
    const map: Record<string, string> = {};
    for (const pkg of packages) {
      const first = pkg.durations.find((d) => d.purchasable) ?? pkg.durations[0];
      if (first) map[pkg.id] = first.id;
    }
    return map;
  }, [packages]);
  const [selected, setSelected] = useState<Record<string, string>>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function checkout(pkg: PackageOption) {
    const durationId = selected[pkg.id];
    if (!durationId) return;
    setBusy(pkg.id);
    setError(null);
    try {
      const result = await apiFetch("/api/v1/payments/checkout", {
        method: "POST",
        body: { packageDurationId: durationId, idempotencyKey: crypto.randomUUID() },
      });
      if (typeof result.checkoutUrl === "string" && result.checkoutUrl) {
        window.location.assign(result.checkoutUrl);
        return;
      }
      setError("The payment gateway did not return a checkout URL.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (packages.length === 0) {
    return <div className="card p-8 text-sm text-slate-600">No packages are currently available for purchase.</div>;
  }

  return (
    <div className="space-y-4">
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      <div className="grid gap-5 xl:grid-cols-3">
        {packages.map((pkg) => {
          const selectedDuration = pkg.durations.find((d) => d.id === selected[pkg.id]);
          const highlighted = pkg.id === initialPackageId;
          return (
            <div key={pkg.id} className={`card flex flex-col p-5 ${highlighted ? "ring-2 ring-teal-600" : ""}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="badge bg-teal-50 capitalize text-teal-700">{pkg.tier}</span>
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">{pkg.serviceName}</span>
              </div>
              <h3 className="mt-2 text-lg font-bold text-slate-900">{pkg.nameEn}</h3>
              <p className="mt-1 flex-1 text-sm text-slate-600">{pkg.descriptionEn || "Credit-based package configured in the live catalog."}</p>
              <div className="mt-4">
                <label className="label" htmlFor={`dur-${pkg.id}`}>Duration</label>
                <select
                  id={`dur-${pkg.id}`}
                  className="input"
                  value={selected[pkg.id] ?? ""}
                  onChange={(e) => setSelected((current) => ({ ...current, [pkg.id]: e.target.value }))}
                >
                  {pkg.durations.map((duration) => (
                    <option key={duration.id} value={duration.id}>
                      {duration.durationMonths} month{duration.durationMonths > 1 ? "s" : ""} — {duration.purchasable ? formatMoney(duration.price, duration.currency) : "Not available"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mt-4 rounded-xl bg-slate-50 p-3 text-sm">
                {selectedDuration?.purchasable ? (
                  <>
                    <p className="text-xl font-extrabold text-slate-900">{formatMoney(selectedDuration.price, selectedDuration.currency)}</p>
                    <p className="text-xs text-slate-500">{formatNumber(selectedDuration.credits)} credits included</p>
                  </>
                ) : (
                  <p className="text-xs leading-5 text-slate-500">This option is not yet configured for purchase. Our team must set a price and credit quantity first.</p>
                )}
              </div>
              {pkg.features.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs leading-5 text-slate-600">
                  {pkg.features.slice(0, 4).map((feature) => <li key={feature}>• {feature}</li>)}
                </ul>
              )}
              <button
                type="button"
                className="btn-primary mt-4"
                disabled={busy !== null || !selectedDuration?.purchasable}
                onClick={() => void checkout(pkg)}
              >
                {busy === pkg.id ? "Starting checkout…" : selectedDuration?.purchasable ? "Purchase package" : "Unavailable"}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
