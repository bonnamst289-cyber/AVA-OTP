# AVA OTP — Development Status

Last updated: 2026-12-25

Status legend:
- `COMPLETED` — Implemented and verified locally
- `PARTIAL` — Partially implemented
- `BLOCKED` — Requires external credentials, official documentation, or hosting access
- `NOT STARTED` — Not implemented

| Module | Status | Notes |
| --- | --- | --- |
| Monorepo architecture (`core`, `web`, `worker`) | COMPLETED | TypeScript workspaces verified |
| MySQL schema, migrations & seed data | COMPLETED | `001_initial.sql`, 5 services / 15 tiers / 60 options |
| Auth (Phone OTP, Google OAuth, Sessions, RBAC) | COMPLETED | 6 roles, permission checks, staff console isolation |
| Public website & SEO pages | COMPLETED | Home, Services, Pricing, Docs, About, Contact, Legal, Announcements |
| Developer Dashboard (`/dashboard/*`) | COMPLETED | Projects, API keys, OTP lab, Bulk calling, AI chatbot, Webhooks, Billing, Support, Account |
| Super Admin & Staff Console (`/staff/*`) | COMPLETED | Dark navy console, `/api/v1/staff/*`, Developers/Staff, Support, Finance/CSV, Providers, Content, Catalog/Queue/Audit |
| OTP security engine | COMPLETED | 6-digit CSPRNG/HMAC, hashed storage, expiry, cooldown, attempt limits, single-use |
| Email OTP (SMTP adapter) | BLOCKED | Adapter complete; requires `SMTP_PASS` in deployment env |
| SMS OTP (BulkSMSBD adapter) | BLOCKED | Adapter complete; requires `SMS_PROVIDER_API_KEY` & sender ID |
| Calling OTP (Agni Systems) | BLOCKED | Mock adapter complete; live Agni API requires official docs & credentials |
| Bulk Calling campaigns & compliance | COMPLETED | CSV parsing, consent, DND/suppression, quiet hours, queue dispatch |
| AI Chatbot API & widget | PARTIAL | Widget, REST API, knowledge base, documents, handover complete; live LLM needs API key (`OPENAI_API_KEY` / `GEMINI_API_KEY` / `ANTHROPIC_API_KEY`) |
| UddoktaPay payments | BLOCKED | Adapter & mock simulator complete; live mode disabled pending verified credentials |
| Worker & Queue (`apps/worker`) | COMPLETED | Bounded batch claiming, retries, Cron recovery (`run-once`), `dist/server.mjs` |
| Webhooks (HMAC, retries, logs) | COMPLETED | Signed payloads, replay window validation, SSRF blocking |
| Health endpoint (`/api/health`) | COMPLETED | Returns DB latency and active provider modes |
| Unit & security tests (Vitest) | COMPLETED | 4 test files, 19 tests passing |
| Live MySQL integration & E2E tests | BLOCKED | Requires running MySQL instance & live provider credentials |
| Deployment docs (Vercel + cPanel) | COMPLETED | `docs/DEPLOYMENT.md` |
