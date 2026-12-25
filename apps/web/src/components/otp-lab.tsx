"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, errorMessage } from "@/lib/client";
import { compactUuid, formatDate, StatusBadge } from "@/lib/format";

interface EntitlementView {
  serviceId: string;
  canUse: boolean;
  reason: string | null;
  creditsRemaining: number | null;
}

interface OtpRow {
  id: string;
  serviceId: string;
  recipientMasked: string;
  purpose: string | null;
  status: string;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  verifiedAt: string | null;
  devCode?: string | null;
}

const OTP_SERVICES = [
  { id: "sms_otp", label: "SMS OTP", placeholder: "+8801712345678" },
  { id: "email_otp", label: "Email OTP", placeholder: "user@example.com" },
  { id: "calling_otp", label: "Calling OTP", placeholder: "+8801712345678" },
];

export function OtpLab({
  projects,
  entitlements,
  initialRequests,
}: {
  projects: Array<{ id: string; name: string }>;
  entitlements: EntitlementView[];
  initialRequests: OtpRow[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"send" | "verify">("send");
  const [serviceId, setServiceId] = useState("sms_otp");
  const [recipient, setRecipient] = useState("");
  const [purpose, setPurpose] = useState("Login verification");
  const [projectId, setProjectId] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [requestId, setRequestId] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sendResult, setSendResult] = useState<any | null>(null);
  const [verifyResult, setVerifyResult] = useState<any | null>(null);

  const selectedService = OTP_SERVICES.find((s) => s.id === serviceId) ?? OTP_SERVICES[0];
  const entitlement = entitlements.find((e) => e.serviceId === serviceId);

  async function send(isResendOf?: string) {
    setBusy(isResendOf ? `resend-${isResendOf}` : "send");
    setError(null);
    setVerifyResult(null);
    try {
      const result = await apiFetch("/api/v1/dashboard/otp", {
        method: "POST",
        body: isResendOf
          ? { action: "resend", requestId: isResendOf }
          : { action: "send", serviceId, recipient, purpose, projectId: projectId || undefined, idempotencyKey: idempotencyKey || undefined },
      });
      setSendResult(result);
      setRequestId(result.requestId);
      setCode("");
      if (!isResendOf) setIdempotencyKey("");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setBusy("verify");
    setError(null);
    try {
      const result = await apiFetch("/api/v1/dashboard/otp", { method: "POST", body: { action: "verify", requestId, code } });
      setVerifyResult(result);
      setCode("");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="card p-5">
        <div className="mb-5 flex gap-2 rounded-xl bg-slate-100 p-1">
          <button type="button" className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${tab === "send" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`} onClick={() => setTab("send")}>
            Send OTP
          </button>
          <button type="button" className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${tab === "verify" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`} onClick={() => setTab("verify")}>
            Verify code
          </button>
        </div>

        {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
        {sendResult && (
          <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
            <p className="font-semibold">Request {compactUuid(sendResult.requestId)} is {sendResult.status}.</p>
            <p className="mt-1 text-xs">Recipient: {sendResult.recipientMasked} · Credits reserved: {sendResult.creditsReserved ?? 0}{sendResult.reused ? " · Reused existing request" : ""}</p>
            {sendResult.devCode && (
              <p className="mt-1 rounded bg-white px-2 py-1 font-mono text-sm">Development code: <strong>{sendResult.devCode}</strong></p>
            )}
            <button type="button" className="btn-ghost btn-sm mt-2" onClick={() => { setRequestId(sendResult.requestId); setTab("verify"); }}>Go to verify</button>
          </div>
        )}
        {verifyResult?.verified && (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            Code verified successfully for request <span className="font-mono">{compactUuid(verifyResult.requestId)}</span>.
          </div>
        )}

        {tab === "send" ? (
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label" htmlFor="otp-service">Service</label>
              <select id="otp-service" className="input" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
                {OTP_SERVICES.map((service) => (
                  <option key={service.id} value={service.id}>{service.label}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">
                {entitlement?.creditsRemaining != null
                  ? `${entitlement.creditsRemaining} credits remaining${entitlement.canUse ? "" : ` (${entitlement.reason})`}`
                  : "No active package for this service."}
              </p>
            </div>
            <div>
              <label className="label" htmlFor="otp-recipient">Recipient</label>
              <input id="otp-recipient" className="input" value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder={selectedService.placeholder} required />
            </div>
            <div>
              <label className="label" htmlFor="otp-purpose">Purpose</label>
              <input id="otp-purpose" className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={160} placeholder="Login verification" />
            </div>
            <div>
              <label className="label" htmlFor="otp-project">Project (optional)</label>
              <select id="otp-project" className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">No project</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="label" htmlFor="otp-idem">Idempotency key (optional)</label>
              <input id="otp-idem" className="input" value={idempotencyKey} onChange={(e) => setIdempotencyKey(e.target.value)} placeholder="Deduplicate accidental retries" maxLength={128} />
            </div>
            <div className="md:col-span-2">
              <button type="button" className="btn-primary" disabled={busy !== null || !recipient.trim()} onClick={() => void send()}>
                {busy === "send" ? "Sending…" : "Send OTP"}
              </button>
              <p className="mt-2 text-xs text-slate-500">A credit is reserved before delivery, settled on verification or confirmed billable submission, and released if delivery fails.</p>
            </div>
          </div>
        ) : (
          <form className="grid gap-4 md:grid-cols-2" onSubmit={verify}>
            <div>
              <label className="label" htmlFor="otp-req">Request ID</label>
              <input id="otp-req" className="input font-mono text-xs" value={requestId} onChange={(e) => setRequestId(e.target.value.trim())} required placeholder="Request ID from send response" />
            </div>
            <div>
              <label className="label" htmlFor="otp-code">Verification code</label>
              <input id="otp-code" className="input text-lg font-bold tracking-[0.3em]" inputMode="numeric" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required placeholder="••••••" />
            </div>
            <div className="md:col-span-2 flex gap-2">
              <button type="submit" className="btn-primary" disabled={busy !== null}>{busy === "verify" ? "Verifying…" : "Verify OTP"}</button>
              <button type="button" className="btn-ghost" disabled={busy !== null || !requestId} onClick={() => void send(requestId)}>
                {busy === `resend-${requestId}` ? "Resending…" : "Resend code"}
              </button>
            </div>
          </form>
        )}
      </div>

      <section className="card p-5">
        <h2 className="mb-4 text-base font-bold text-slate-900">Recent OTP requests</h2>
        <div className="table-wrap">
          <table className="table-base">
            <thead>
              <tr><th>Request</th><th>Service</th><th>Recipient</th><th>Purpose</th><th>Status</th><th>Attempts</th><th>Created</th><th></th></tr>
            </thead>
            <tbody>
              {initialRequests.map((item) => (
                <tr key={item.id}>
                  <td className="font-mono text-xs">{compactUuid(item.id)}</td>
                  <td>{OTP_SERVICES.find((s) => s.id === item.serviceId)?.label ?? item.serviceId}</td>
                  <td>{item.recipientMasked}</td>
                  <td className="text-xs">{item.purpose || "—"}</td>
                  <td><StatusBadge status={item.status} /></td>
                  <td className="text-xs">{item.attempts}/{item.maxAttempts}</td>
                  <td className="text-xs text-slate-500">{formatDate(item.createdAt, true)}</td>
                  <td><button type="button" className="btn-ghost btn-sm" onClick={() => { setRequestId(item.id); setTab("verify"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Verify</button></td>
                </tr>
              ))}
              {initialRequests.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-slate-500">No OTP requests yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
