#!/usr/bin/env node
/**
 * Push AVA OTP environment variables to Vercel and run `npm run db:setup`.
 *
 * Usage:
 *   node scripts/vercel-setup.mjs --file .env.vercel.local [--targets production] [--dry-run]
 *
 * Options:
 *   --file <path>       Local file with the values (default: .env.vercel.local). Never commit it.
 *   --targets <list>    Comma-separated Vercel environments: production,preview,development.
 *                       Default: production.
 *   --dry-run           Validate and show variable names only. Changes nothing.
 *   --skip-vercel       Do not push to Vercel.
 *   --skip-db           Do not run npm run db:setup.
 *   --help              Show this help.
 *
 * The script never prints secret values.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const IS_WIN = process.platform === "win32";
const ROOT = resolve(import.meta.dirname, "..");

const REQUIRED = [
  "APP_URL",
  "APP_ENV",
  "WORKER_URL",
  "NEXT_PUBLIC_APP_URL",
  "SESSION_SECRET",
  "CREDENTIAL_ENCRYPTION_KEY",
  "WORKER_API_KEY",
  "CRON_SECRET",
];

const OPTIONAL = [
  "OTP_SECRET",
  "SESSION_COOKIE_NAME",
  "SESSION_TTL_DAYS",
  "DEV_EXPOSE_OTP",
  "MAINTENANCE_MODE",
  "BOOTSTRAP_TOKEN",
  "BOOTSTRAP_ADMIN_PHONES",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REDIRECT_URI",
  "AUTH_SMS_TRANSPORT",
  "EMAIL_TRANSPORT",
  "MYSQL_PORT",
  "MYSQL_SSL",
  "MYSQL_SSL_REJECT_UNAUTHORIZED",
  "MYSQL_CONNECTION_LIMIT",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_FROM_EMAIL",
  "SMTP_FROM_NAME",
  "SMTP_REQUIRE_TLS",
  "SMS_PROVIDER",
  "SMS_PROVIDER_BASE_URL",
  "SMS_PROVIDER_API_KEY",
  "SMS_PROVIDER_SENDER_ID",
  "SMS_PROVIDER_TIMEOUT_MS",
  "VOICE_PROVIDER",
  "VOICE_PROVIDER_BASE_URL",
  "VOICE_PROVIDER_API_KEY",
  "VOICE_PROVIDER_SENDER_ID",
  "VOICE_PROVIDER_TIMEOUT_MS",
  "AI_DEFAULT_PROVIDER",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "OPENAI_MODEL",
  "GEMINI_API_KEY",
  "GEMINI_BASE_URL",
  "GEMINI_MODEL",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_MODEL",
  "AI_TIMEOUT_MS",
  "AI_MAX_OUTPUT_TOKENS",
  "PAYMENT_PROVIDER",
  "PAYMENT_LIVE_ENABLED",
  "UDDOKTAPAY_BASE_URL",
  "UDDOKTAPAY_API_KEY",
  "PAYMENT_RETURN_URL",
  "PAYMENT_CANCEL_URL",
  "PAYMENT_WEBHOOK_URL",
  "PRICING_EMAIL_OTP_BDT",
  "PRICING_SMS_OTP_BDT",
  "PRICING_CALLING_OTP_BDT",
  "SUPER_ADMIN_ALERT_PHONES",
  "WORKER_BATCH_SIZE",
  "JOB_LOCK_TIMEOUT_SECONDS",
];

const VALID_TARGETS = ["production", "preview", "development"];

function parseArgs(argv) {
  const opts = { file: ".env.vercel.local", targets: ["production"], dryRun: false, skipVercel: false, skipDb: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      console.log(readFileSync(new URL(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\*\*?/, "").replace(/^\s*\* ?/gm, ""));
      process.exit(0);
    } else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--skip-vercel") opts.skipVercel = true;
    else if (arg === "--skip-db") opts.skipDb = true;
    else if (arg === "--file") opts.file = argv[++i];
    else if (arg === "--targets") opts.targets = String(argv[++i] || "").split(",").map((s) => s.trim()).filter(Boolean);
    else fail(`Unknown argument: ${arg}. Use --help.`);
  }
  if (!opts.file) fail("--file needs a path.");
  const bad = opts.targets.filter((t) => !VALID_TARGETS.includes(t));
  if (bad.length || opts.targets.length === 0) fail(`Invalid --targets value. Use: ${VALID_TARGETS.join(", ")}.`);
  return opts;
}

function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

function parseEnvFile(text) {
  const out = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("[")) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const key = match[1];
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (value.endsWith(" #")) value = value.slice(0, -2).trimEnd();
    out[key] = value;
  }
  return out;
}

function mask(value) {
  if (!value) return "(empty)";
  if (value.length <= 6) return "****";
  return `${value.slice(0, 3)}…${value.slice(-2)} (${value.length} chars)`;
}

function run(command, args, input) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    shell: IS_WIN,
    encoding: "utf8",
    input,
    stdio: input === undefined ? "inherit" : ["pipe", "inherit", "inherit"],
  });
  if (result.error) fail(`${command} failed to start: ${result.error.message}`);
  return result.status ?? 1;
}

function validate(values) {
  const errors = [];
  for (const key of REQUIRED) {
    if (!values[key]) errors.push(`Missing required variable: ${key}`);
  }

  const hasUrl = Boolean(values.DATABASE_URL);
  const hasParts = Boolean(values.MYSQL_HOST && values.MYSQL_USER && values.MYSQL_DATABASE);
  if (!hasUrl && !hasParts) {
    errors.push("Database is not set. Provide DATABASE_URL, or MYSQL_HOST, MYSQL_USER, MYSQL_DATABASE and MYSQL_PASSWORD.");
  }
  if (!hasUrl && hasParts && values.MYSQL_PASSWORD === undefined) {
    errors.push("Missing required variable: MYSQL_PASSWORD (use an empty value if the host has no password).");
  }

  for (const key of ["APP_URL", "NEXT_PUBLIC_APP_URL", "WORKER_URL"]) {
    if (values[key] && !/^https?:\/\//.test(values[key])) errors.push(`${key} must start with http:// or https://`);
  }
  if (values.APP_ENV && values.APP_ENV !== "production" && values.APP_ENV !== "staging") {
    errors.push("APP_ENV must be production for a Vercel deployment.");
  }
  if (values.SESSION_SECRET && values.SESSION_SECRET.length < 32) {
    errors.push("SESSION_SECRET must be at least 32 characters.");
  }
  if (values.CREDENTIAL_ENCRYPTION_KEY) {
    const bytes = Buffer.from(values.CREDENTIAL_ENCRYPTION_KEY, "base64").length;
    if (bytes !== 32) errors.push("CREDENTIAL_ENCRYPTION_KEY must be base64 of 32 random bytes (openssl rand -base64 32).");
  }
  if (values.PAYMENT_LIVE_ENABLED && values.PAYMENT_LIVE_ENABLED !== "false") {
    errors.push("PAYMENT_LIVE_ENABLED must stay false until payment credentials are verified.");
  }
  return errors;
}

function vercel(args, input) {
  return run("npx", ["--yes", "vercel@latest", ...args], input);
}

const opts = parseArgs(process.argv.slice(2));
const envPath = resolve(ROOT, opts.file);
if (!existsSync(envPath)) fail(`Env file not found: ${envPath}`);

const values = parseEnvFile(readFileSync(envPath, "utf8"));

// Default NEXT_PUBLIC_APP_URL to APP_URL, and safe payment defaults when not given.
if (!values.NEXT_PUBLIC_APP_URL && values.APP_URL) values.NEXT_PUBLIC_APP_URL = values.APP_URL;
if (!values.PAYMENT_PROVIDER) values.PAYMENT_PROVIDER = "mock";
if (!values.PAYMENT_LIVE_ENABLED) values.PAYMENT_LIVE_ENABLED = "false";

const errors = validate(values);
const toPush = [...new Set([...REQUIRED, ...OPTIONAL, "DATABASE_URL", "MYSQL_HOST", "MYSQL_USER", "MYSQL_PASSWORD", "MYSQL_DATABASE"])].filter(
  (key) => values[key] !== undefined && values[key] !== "",
);

if (errors.length > 0) {
  for (const error of errors) console.error(`ERROR: ${error}`);
  process.exit(1);
}

console.log(`Env file: ${envPath}`);
console.log(`Vercel targets: ${opts.targets.join(", ")}`);
console.log(`Variables (${toPush.length}):`);
for (const key of toPush) console.log(`  ${key}=${mask(values[key])}`);

if (!opts.skipVercel && !opts.dryRun) {
  console.log("\nChecking Vercel login...");
  if (vercel(["whoami"]) !== 0) fail("Vercel CLI is not logged in. Run: npx vercel login");
  for (const target of opts.targets) {
    for (const key of toPush) {
      process.stdout.write(`  ${key} -> ${target} ... `);
      const status = vercel(["env", "add", key, target, "--force"], values[key]);
      console.log(status === 0 ? "ok" : "FAILED");
      if (status !== 0) fail(`Could not set ${key} for ${target}.`);
    }
  }
}

if (!opts.skipDb && !opts.dryRun) {
  console.log("\nRunning db:setup (migrate + seed)...");
  const status = spawnSync("npm", ["run", "db:setup"], {
    cwd: ROOT,
    stdio: "inherit",
    shell: IS_WIN,
    env: { ...process.env, ...values },
  }).status;
  if (status !== 0) fail("npm run db:setup failed. Check the database connection values.");
}

console.log(opts.dryRun ? "\nDry run complete. Nothing was changed." : "\nDone.");
