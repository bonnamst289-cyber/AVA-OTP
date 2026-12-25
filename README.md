# AVA OTP

Universal OTP Verification, Bulk Calling, and AI Chatbot API SaaS platform built by **AVA IT**.

- **Website target:** https://otp.avahost.casa
- **Worker target:** https://worker.avahost.casa
- **Repository:** https://github.com/bonnamst289-cyber/AVA-OTP

## Architecture

This repository is an npm workspaces monorepo:

- `packages/core` — Shared domain logic, MySQL database layer, migrations, seeds, OTP engine, billing/credit ledger, provider adapters (SMTP, BulkSMSBD, Voice/Agni stub, AI, UddoktaPay), queue engine, RBAC, webhooks, campaigns, chatbot, support, and admin modules.
- `apps/web` — Next.js App Router frontend, public marketing site, developer dashboard (`/dashboard/*`), dark-navy Super Admin & Staff console (`/staff/*`), embeddable chatbot widget (`/widget.js`), and versioned REST APIs (`/api/v1/*`, `/api/health`).
- `apps/worker` — Standalone Node.js worker application (`dist/server.mjs`) built for cPanel Node.js hosting with bounded batches, atomic MySQL job claiming, retries, Cron recovery (`worker:once`), and health endpoints.
- `tests/` — Vitest unit and security test suites.
- `docs/` — Deployment and integration guides.

## Five Independent Services

Each service maintains its own subscription, package, balance, usage history, billing, expiry, and limits. Credits are never shared across services. No automatic renewal.

1. **Email OTP** (`email_otp`)
2. **SMS OTP** (`sms_otp`)
3. **Calling OTP** (`calling_otp`)
4. **Bulk Calling Service** (`bulk_calling`)
5. **AI Chatbot API** (`ai_chatbot`)

Each service has **3 tiers** (`basic`, `premium`, `advanced`) × **4 durations** (`1`, `3`, `6`, `12` months) = **15 package tiers / 60 duration-specific purchase options**, configured in MySQL via the Super Admin Console (`/staff/settings`).

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Copy environment template and configure MySQL + secrets
cp .env.example .env.local

# 3. Run database migrations and seed catalog/roles/content
npm run db:setup

# 4. Bootstrap initial Super Admin (requires BOOTSTRAP_TOKEN in env)
npm run admin:bootstrap

# 5. Start web app and worker in development
npm run dev
npm run dev:worker
```

## Verification Commands

```bash
npm run typecheck   # TypeScript across @ava-otp/core, @ava-otp/web, @ava-otp/worker
npm run lint        # ESLint across repository
npm run test        # Vitest unit & security tests
npm run build       # Production build (web + typecheck core & worker)
npm run build -w @ava-otp/worker  # Bundle cPanel worker (dist/server.mjs)
```

## Documentation

- [DEVELOPMENT_STATUS.md](./DEVELOPMENT_STATUS.md) — Current implementation status per module and external blockers.
- [TASKS.md](./TASKS.md) — Complete phase checklist.
- [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) — Exact Vercel and cPanel Worker deployment instructions.
- `.env.example` — All supported environment variables (never commit real secrets).
