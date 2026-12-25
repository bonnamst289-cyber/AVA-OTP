import Link from "next/link";

export const metadata = { title: "API Reference" };

const sections = [
  {
    title: "Authentication & keys",
    items: [
      ["Authorization", "Send your secret API key as `Authorization: Bearer ava_sec_…` on every server-side request."],
      ["Widget keys", "Widget keys (`ava_wid_…`) are public-facing and only work from the domain verified in your chatbot settings."],
      ["Scopes", "OTP keys need `otp.send`, `otp.verify`, and `otp.read`. Chatbot keys need `chatbot.chat`. Campaign actions require `campaigns.manage`."],
    ],
  },
  {
    title: "OTP API",
    items: [
      ["POST /api/v1/otp/send", "Start a passwordless phone OTP session. Body: `{ phone, projectId?, purpose?, ttlSeconds? }`. Returns a request id; the code is sent to the phone and never returned in production."],
      ["POST /api/v1/otp/verify", "Verify a code. Body: `{ requestId, code }`. On success the request becomes verified; credits are settled only for verified deliveries."],
      ["POST /api/v1/otp/resend", "Issue a fresh code for a pending request. Body: `{ requestId }`. The previous code is invalidated immediately."],
      ["GET /api/v1/otp/send?id=…", "Fetch the status of a recent OTP request (or list recent requests when `id` is omitted). Requires `otp.read`."],
    ],
  },
  {
    title: "Chatbot API",
    items: [
      ["POST /api/v1/chat", "Send a visitor message to the chatbot bound to your secret key. Body: `{ message, conversationId?, visitorId?, pageUrl? }`. Returns `{ conversationId, visitorId, reply, creditsUsed, tokens }`."],
      ["Widget config", "GET `/api/v1/widget/{widgetKey}/config` — returns widget appearance and suggested questions for the verified origin."],
      ["Widget chat", "POST `/api/v1/widget/{widgetKey}/chat` — same interaction model as the REST endpoint, authorised by the widget key and Origin header."],
      ["Widget polling", "GET `/api/v1/widget/{widgetKey}/conversations/{conversationId}?visitorId=…&sinceId=…` — fetch new human agent replies."],
    ],
  },
  {
    title: "Webhooks",
    items: [
      ["Signature", "Every delivery includes `X-Ava-Signature: t=<unix>,v1=<hex>`; compute HMAC-SHA256 over `${t}.${rawBody}` with the endpoint secret and compare in constant time."],
      ["Events", "Events include `otp.requested`, `otp.verified`, `otp.failed`, `campaign.completed`, `campaign.failed`, `payment.completed`, `payment.failed`, and `chatbot.message`."],
      ["Retries", "Failed deliveries are retried with backoff. Reject duplicates using the `X-Ava-Event-Id` header."],
    ],
  },
];

export default function ApiReferencePage() {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-700">Developers</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">API reference</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Use server-side API keys for OTP, chatbot, and campaign automation. Create keys and projects in <Link href="/dashboard/projects" className="font-semibold text-teal-700 underline">Projects &amp; API keys</Link>, configure endpoints in <Link href="/dashboard/webhooks" className="font-semibold text-teal-700 underline">Webhooks</Link>.
        </p>
      </div>

      <div className="card p-5">
        <h2 className="text-base font-bold text-slate-900">Base URL</h2>
        <code className="mt-2 block rounded-lg bg-slate-900 px-3 py-2 text-xs text-emerald-200">{typeof process !== "undefined" ? (process.env.NEXT_PUBLIC_APP_URL || "https://your-domain.example") : ""}/api/v1</code>
        <p className="mt-2 text-xs text-slate-500">All endpoints return JSON. Errors use the shape <code>{`{ "error": { "code": "…", "message": "…" } }`}</code>.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {sections.map((section) => (
          <section key={section.title} className="card p-5">
            <h2 className="text-base font-bold text-slate-900">{section.title}</h2>
            <dl className="mt-3 space-y-3">
              {section.items.map(([name, desc]) => (
                <div key={name} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                  <dt className="font-mono text-xs font-bold text-teal-800">{name}</dt>
                  <dd className="mt-1 text-xs leading-5 text-slate-600">{desc}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}
