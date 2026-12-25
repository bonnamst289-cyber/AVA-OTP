import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export const metadata = { title: "API Documentation" };

const OTP_SEND_RESPONSE = `{
  "requestId": "8f2c...",
  "serviceId": "sms_otp",
  "channel": "sms",
  "projectId": null,
  "recipientMasked": "+8801*****5678",
  "status": "queued",
  "expiresAt": "2026-01-01T12:10:00.000Z",
  "resendAvailableAt": "2026-01-01T12:01:00.000Z",
  "creditsReserved": 1,
  "reused": false
}`;

const CHAT_RESPONSE = `{
  "conversationId": "c0a1...",
  "visitorId": "visitor-abc",
  "reply": "Yes, we offer 1, 3, 6 and 12 month packages...",
  "sources": [{ "type": "faq", "question": "What durations are available?" }],
  "handover": false
}`;

export default function DocsPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <p className="text-sm font-bold uppercase tracking-widest text-teal-700">Developer documentation</p>
        <h1 className="mt-2 text-4xl font-black tracking-tight text-slate-900">AVA OTP API reference</h1>
        <p className="mt-4 max-w-3xl text-slate-600">
          Integrate OTP verification, bulk calling campaigns and AI chatbots using your project API keys. All endpoints accept
          and return JSON over HTTPS.
        </p>

        <section className="prose-copy mt-10">
          <h2>Authentication</h2>
          <p>
            Create a project in your dashboard and generate a <strong>secret API key</strong> (<code>ava_sec_…</code>). Send it
            as a Bearer token. Keys are shown once, stored hashed, and can be rotated or revoked at any time.
          </p>
          <pre>{`Authorization: Bearer ava_sec_your_secret_key
Content-Type: application/json`}</pre>
          <p>
            Widget keys (<code>ava_wid_…</code>) are used only by the browser chatbot widget. Never expose secret keys in
            client-side code. Scope defaults include <code>otp.send</code>, <code>otp.verify</code>, <code>otp.read</code> and{" "}
            <code>chatbot.chat</code>.
          </p>

          <h2>OTP verification</h2>
          <p>
            Use one service ID per request: <code>email_otp</code>, <code>sms_otp</code> or <code>calling_otp</code>. Calls are
            billed from the credit wallet of the matching service. Credits are reserved before delivery, settled on verified
            delivery, and released if delivery fails. The code itself is never returned by the API, except in explicit
            development mode.
          </p>
          <pre>{`POST /api/v1/otp/send
{
  "serviceId": "sms_otp",
  "recipient": "+8801712345678",
  "purpose": "Login verification",
  "purposeDescription": "optional",
  "projectId": "optional-project-id",
  "idempotencyKey": "optional-dedupe-key"
}`}</pre>
          <p>Response:</p>
          <pre>{OTP_SEND_RESPONSE}</pre>
          <pre>{`POST /api/v1/otp/verify
{
  "requestId": "request-id-from-send",
  "code": "123456"
}`}</pre>
          <p>
            Incorrect codes consume an attempt (default maximum 5). Expired, cancelled or too many failed attempts require a new
            request. Resend invalidates the previous code and is subject to a configurable cooldown.
          </p>
          <pre>{`POST /api/v1/otp/resend
{ "requestId": "request-id-from-send" }`}</pre>

          <h2>AI Chatbot</h2>
          <p>
            Create a chatbot in the dashboard, add knowledge entries or text/HTML/Markdown documents, and verify your domain
            before embedding. The API chat endpoint uses your secret key; the widget endpoint uses the widget key and requires a
            verified domain when domain enforcement is enabled.
          </p>
          <pre>{`POST /api/v1/chat
Authorization: Bearer ava_sec_...
{
  "message": "What package durations do you offer?",
  "conversationId": "optional-existing-conversation-id",
  "visitorId": "optional-visitor-id",
  "pageUrl": "https://example.com/pricing"
}`}</pre>
          <p>Response example:</p>
          <pre>{CHAT_RESPONSE}</pre>
          <p>
            Widget config: <code>GET /api/v1/widget/{`{widgetKey}`}/config</code> with the embedding page&apos;s Origin header.
            Widget chat: <code>POST /api/v1/widget/{`{widgetKey}`}/chat</code>. Visitor polling:{" "}
            <code>GET /api/v1/widget/{`{widgetKey}`}/conversations/{`{conversationId}`}?visitorId=…&amp;sinceId=0</code>.
          </p>

          <h2>Errors</h2>
          <p>All errors share a stable envelope. Handle requests by status code and error code, not message text.</p>
          <pre>{`{
  "error": {
    "code": "INSUFFICIENT_CREDITS",
    "message": "Not enough credits...",
    "details": { "required": 1, "available": 0 }
  }
}`}</pre>
          <ul>
            <li><code>400</code> validation or malformed request</li>
            <li><code>401</code> missing or invalid API key / session</li>
            <li><code>403</code> insufficient scope, suspended project or unverified domain</li>
            <li><code>404</code> resource not found or not owned by the caller</li>
            <li><code>409</code> duplicate resource, idempotency conflict or package not purchasable</li>
            <li><code>429</code> rate limit or cooldown exceeded — honour retry-after details</li>
            <li><code>502 / 503</code> provider failure or feature not configured</li>
          </ul>

          <h2>Webhooks</h2>
          <p>
            Register HTTPS webhook endpoints in the dashboard and choose events such as <code>otp.delivered</code>,{" "}
            <code>otp.verified</code>, <code>otp.failed</code>, <code>campaign.completed</code>,{" "}
            <code>payment.success</code> and <code>chatbot.handover</code>. Payloads are signed with your endpoint secret using
            HMAC-SHA256. Verify the timestamp and signature before processing, and respond with any 2xx status promptly.
          </p>

          <h2>Rate limits and idempotency</h2>
          <p>
            Rate limits depend on your active package and settings. Use <code>idempotencyKey</code> on send requests so retries do
            not create duplicate OTP messages. Payment checkout also accepts an idempotency key and reuses an in-flight
            transaction.
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
