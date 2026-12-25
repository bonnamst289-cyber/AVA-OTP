# AVA OTP — Implementation Checklist

- [x] Phase 1: Project initialization, workspace inspection, architecture, dependencies
- [x] Phase 2: MySQL schema (`001_initial.sql`), migrations, seed data, DB layer
- [x] Phase 3: Authentication, sessions, RBAC, tenant isolation
- [x] Phase 4: Public website and responsive UI (incl. `error.tsx` & `not-found.tsx`)
- [x] Phase 5: Developer dashboard and project/key management
- [x] Phase 6: Super Admin & Staff dark-navy console (`/staff/*` + `/api/v1/staff/*`)
- [x] Phase 7: Package, subscription, credit, and billing engine (5 services, 15 tiers, 60 options)
- [x] Phase 8: OTP security engine and Email OTP adapter
- [x] Phase 9: SMS OTP provider adapter (BulkSMSBD) — live credentials required
- [x] Phase 10: Calling OTP provider adapter (mock active; Agni blocked on official docs)
- [x] Phase 11: Bulk Calling campaigns, CSV import, consent, quiet hours, suppression
- [x] Phase 12: AI Chatbot API, embeddable widget, knowledge base, documents, handover
- [x] Phase 13: UddoktaPay adapter & payment verification (live disabled pending creds)
- [x] Phase 14: Worker, MySQL queue, webhooks, Cron recovery
- [x] Phase 15: Support tickets, finance reports, CSV exports, notifications
- [x] Phase 16: Unit & security tests (Vitest — 19 tests passing); live DB E2E pending MySQL
- [x] Phase 17: Production build verification, `README.md`, `DEVELOPMENT_STATUS.md`, `docs/DEPLOYMENT.md`
