"use client";

import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";

export function ContactForm() {
  const [status, setStatus] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Array<{ path: string; message: string }>>([]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      name: String(form.get("name") ?? ""),
      email: String(form.get("email") ?? ""),
      phone: String(form.get("phone") ?? ""),
      subject: String(form.get("subject") ?? ""),
      message: String(form.get("message") ?? ""),
    };
    setStatus("busy");
    setError(null);
    setFieldErrors([]);
    try {
      await apiFetch("/api/v1/contact", { method: "POST", body });
      setStatus("done");
      event.currentTarget.reset();
    } catch (err) {
      setStatus("idle");
      setError(errorMessage(err));
      const details = (err as { details?: { issues?: Array<{ path: string; message: string }> } })?.details;
      if (details?.issues) setFieldErrors(details.issues);
    }
  }

  if (status === "done") {
    return (
      <div className="card p-8 text-center">
        <h2 className="text-xl font-bold text-slate-900">Message received</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Thank you for reaching out. Our team will review your message and respond to the email address you provided.
        </p>
        <button type="button" className="btn-ghost mt-5" onClick={() => setStatus("idle")}>Send another message</button>
      </div>
    );
  }

  return (
    <form className="card space-y-4 p-6" onSubmit={submit}>
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
          {fieldErrors.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs">
              {fieldErrors.map((issue, index) => <li key={index}>{issue.path}: {issue.message}</li>)}
            </ul>
          )}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="c-name">Your name</label>
          <input id="c-name" name="name" className="input" required minLength={2} maxLength={120} placeholder="Full name" />
        </div>
        <div>
          <label className="label" htmlFor="c-email">Email address</label>
          <input id="c-email" name="email" type="email" className="input" required maxLength={254} placeholder="you@example.com" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="c-phone">Phone (optional)</label>
          <input id="c-phone" name="phone" type="tel" className="input" maxLength={20} placeholder="+8801XXXXXXXXX" />
        </div>
        <div>
          <label className="label" htmlFor="c-subject">Subject</label>
          <input id="c-subject" name="subject" className="input" required minLength={3} maxLength={200} placeholder="How can we help?" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="c-message">Message</label>
        <textarea id="c-message" name="message" className="input min-h-36" required minLength={10} maxLength={5000} placeholder="Tell us about your use case or question…" />
      </div>
      <button type="submit" className="btn-primary w-full sm:w-auto" disabled={status === "busy"}>
        {status === "busy" ? "Sending…" : "Send message"}
      </button>
      <p className="text-xs text-slate-400">We use your details only to respond to this inquiry. Please do not include passwords or API keys.</p>
    </form>
  );
}
