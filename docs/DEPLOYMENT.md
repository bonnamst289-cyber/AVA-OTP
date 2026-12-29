# Deployment Guide — AVA OTP

Intended production targets:
- **Frontend & Serverless API (Vercel):** `https://otp.avahost.casa`
- **Background Worker (cPanel Node.js App):** `https://worker.avahost.casa`

> Never commit `.env` files, database passwords, SMTP passwords, or provider API keys to Git. Never expose MySQL port `3306` publicly.

---

## 1. MySQL Database Setup

1. Create a MySQL database (e.g. `ava_otp`) and a dedicated least-privilege user.
2. Allow access only from the cPanel worker host and Vercel (via private networking/proxy/TLS as appropriate for your hosting environment).
3. Run migrations and seeds once from a trusted environment:
   ```bash
   npm run db:setup
   ```
4. Bootstrap the initial Super Admin (set `BOOTSTRAP_TOKEN` and `BOOTSTRAP_ADMIN_PHONES` first):
   ```bash
   npm run admin:bootstrap
   ```

---

## 2. Vercel Deployment (Frontend + API)

1. Import the repository `https://github.com/bonnamst289-cyber/AVA-OTP` into Vercel.
2. Keep the **Root Directory** at the repository root. The root `vercel.json` sets the monorepo commands for `apps/web`:
   - Framework: Next.js
   - Install Command: `npm install`
   - Build Command: `npm run build -w @ava-otp/web`
   - Output Directory: `apps/web/.next`
3. Configure **Environment Variables** in Vercel (copy keys from `.env.example`):
   - `APP_URL=https://otp.avahost.casa`
   - `APP_ENV=production`
   - `WORKER_URL=https://worker.avahost.casa`
   - `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_SSL`
   - `SESSION_SECRET`, `CREDENTIAL_ENCRYPTION_KEY`, `WORKER_API_KEY`, `CRON_SECRET`
   - `SMTP_HOST=s16us.whiteservers.net`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER=no-reply@avahost.casa`, `SMTP_PASS` (enter privately in Vercel), `SMTP_FROM_EMAIL=no-reply@avahost.casa`, `SMTP_FROM_NAME=AVA OTP`
   - Optional: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
   - Optional: `SMS_PROVIDER_API_KEY`, `SMS_PROVIDER_SENDER_ID`
   - Optional: `OPENAI_API_KEY` / `GEMINI_API_KEY` / `ANTHROPIC_API_KEY`
   - Payment: keep `PAYMENT_LIVE_ENABLED=false` until UddoktaPay credentials and callbacks are verified.
4. Assign custom domain `otp.avahost.casa` and verify `GET https://otp.avahost.casa/api/health`.

---

## 3. cPanel Node.js Worker Deployment

1. Build the standalone worker bundle:
   ```bash
   npm run build -w @ava-otp/worker
   ```
   This outputs `apps/worker/dist/server.mjs`.
2. In cPanel → **Setup Node.js App**:
   - Node.js version: `20+`
   - Application mode: `Production`
   - Application root: path containing `apps/worker`
   - Application URL: `worker.avahost.casa`
   - Application startup file: `dist/server.mjs`
3. Add environment variables in cPanel (matching `MYSQL_*`, `CREDENTIAL_ENCRYPTION_KEY`, `WORKER_API_KEY`, `CRON_SECRET`, `SMTP_*`, provider keys, and `PORT`).
4. Start the application and verify its health endpoint over HTTPS.
5. Configure a **cPanel Cron Job** (every 1–5 minutes) for bounded queue recovery on shared hosting:
   ```bash
   cd /path/to/ava-otp && npm run worker:once
   ```
   (Or call the authenticated worker recovery endpoint with `CRON_SECRET`.)
