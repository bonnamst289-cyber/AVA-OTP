"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { apiFetch, errorMessage } from "@/lib/client";

type Step = "request" | "verify";

export function LoginForm({ googleEnabled }: { googleEnabled: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const initialMode = params.get("mode") === "signup" ? "signup" : "login";
  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const initialChallenge = params.get("challenge");
  const initialPhone = params.get("phone");
  const [step, setStep] = useState<Step>(initialChallenge && initialPhone ? "verify" : "request");
  const [phone, setPhone] = useState(initialChallenge && initialPhone ? initialPhone : "");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(initialChallenge && initialPhone ? initialChallenge : null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(params.get("error") ? "Sign-in could not be completed. Please try again." : null);
  const [notice, setNotice] = useState<string | null>(null);
  const nextPath = params.get("next") || "";

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((v) => Math.max(0, v - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  async function requestOtp(_isResend = false) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const payload = { phone, name: name || undefined, purpose: mode === "signup" ? "signup" : "login" };
      const result = await apiFetch("/api/v1/auth/otp/request", { method: "POST", body: payload });
      setChallengeId(result.challengeId);
      setPhone(result.phone ?? phone);
      setDevCode(typeof result.devCode === "string" ? result.devCode : null);
      setResendIn(Number(result.resendAfterSeconds ?? 60));
      setStep("verify");
      setNotice("We sent a verification code by SMS.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(event: React.FormEvent) {
    event.preventDefault();
    if (!challengeId) return;
    setError(null);
    setBusy(true);
    try {
      const result = await apiFetch("/api/v1/auth/otp/verify", { method: "POST", body: { challengeId, code } });
      const destination = nextPath.startsWith("/") ? nextPath : result.redirectTo || "/dashboard";
      router.replace(destination);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="card w-full max-w-md p-7">
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{step === "request" ? (mode === "signup" ? "Create your developer account" : "Welcome back") : "Enter your code"}</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          {step === "request" ? "Use your mobile number. We will send a one-time password by SMS." : `We sent a code to ${phone}.`}
        </p>
      </div>

      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
      {notice && step === "verify" && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {notice}
          {devCode && (
            <p className="mt-1 font-mono text-xs text-emerald-900">
              Development code: <strong>{devCode}</strong>
            </p>
          )}
        </div>
      )}

      {step === "request" ? (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void requestOtp(false);
          }}
        >
          {mode === "signup" && (
            <div>
              <label className="label" htmlFor="name">Full name</label>
              <input id="name" name="name" className="input" placeholder="Rahim Ahmed" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} />
            </div>
          )}
          <div>
            <label className="label" htmlFor="phone">Mobile number</label>
            <input
              id="phone"
              name="phone"
              type="tel"
              inputMode="tel"
              className="input"
              placeholder="+8801XXXXXXXXX"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
            <p className="mt-1 text-xs text-slate-400">Bangladesh numbers may be entered as 01XXXXXXXXX or +8801XXXXXXXXX.</p>
          </div>
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? "Sending code…" : "Send verification code"}
          </button>

          <div className="relative py-2 text-center text-xs uppercase tracking-wide text-slate-400">
            <span className="relative z-10 bg-white px-3">or</span>
            <span className="absolute left-0 top-1/2 h-px w-full bg-slate-200" />
          </div>

          {googleEnabled ? (
            <a href="/api/v1/auth/google" className="btn-ghost w-full">
              Continue with Google
            </a>
          ) : (
            <button type="button" className="btn-ghost w-full" disabled title="Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable Google sign-in">
              Continue with Google (not configured)
            </button>
          )}

          <p className="text-center text-sm text-slate-500">
            {mode === "signup" ? "Already have an account?" : "New to AVA OTP?"}{" "}
            <button
              type="button"
              className="font-semibold text-teal-700 hover:underline"
              onClick={() => setMode(mode === "signup" ? "login" : "signup")}
            >
              {mode === "signup" ? "Sign in" : "Create an account"}
            </button>
          </p>
        </form>
      ) : (
        <form className="space-y-4" onSubmit={verifyOtp}>
          <div>
            <label className="label" htmlFor="code">Verification code</label>
            <input
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{4,8}"
              maxLength={8}
              className="input text-center text-xl font-bold tracking-[0.4em]"
              placeholder="••••••"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
              required
              autoFocus
            />
          </div>
          <button type="submit" className="btn-primary w-full" disabled={busy || code.length < 4}>
            {busy ? "Verifying…" : "Verify and continue"}
          </button>
          <div className="flex items-center justify-between text-sm">
            <button
              type="button"
              className="text-slate-500 hover:text-slate-800"
              onClick={() => {
                setStep("request");
                setCode("");
                setError(null);
                setNotice(null);
              }}
            >
              Change number
            </button>
            <button
              type="button"
              className="font-semibold text-teal-700 hover:underline disabled:opacity-50"
              disabled={busy || resendIn > 0}
              onClick={() => void requestOtp(true)}
            >
              {resendIn > 0 ? `Resend in ${resendIn}s` : "Resend code"}
            </button>
          </div>
        </form>
      )}

      <p className="mt-6 text-center text-xs leading-5 text-slate-400">
        By continuing you agree to our <Link href="/legal/terms" className="underline">Terms</Link> and{" "}
        <Link href="/legal/privacy" className="underline">Privacy Policy</Link>.
      </p>
    </div>
  );
}
