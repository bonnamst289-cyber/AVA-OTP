import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";

for (const candidate of [
  resolve(process.cwd(), ".env.local"),
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env.local"),
  resolve(process.cwd(), "../../.env"),
]) {
  if (existsSync(candidate)) config({ path: candidate, override: false, quiet: true });
}

function arg(name: string): string | undefined {
  const exact = process.argv.find((value) => value.startsWith(`--${name}=`));
  if (exact) return exact.slice(name.length + 3);
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0) return process.argv[index + 1];
  return undefined;
}

const { bootstrapSuperAdmin } = await import("../src/auth");
const { closePool } = await import("../src/db");

const token = arg("token") ?? process.env.BOOTSTRAP_TOKEN ?? "";
const phone = arg("phone") ?? process.env.BOOTSTRAP_ADMIN_PHONE ?? "";
const name = arg("name") ?? process.env.BOOTSTRAP_ADMIN_NAME ?? "Super Admin";

if (!token || !phone) {
  console.error(
    "Usage: npm run admin:bootstrap -- --phone +8801XXXXXXXXX --name \"Your Name\" --token <BOOTSTRAP_TOKEN>\n" +
      "Or set BOOTSTRAP_TOKEN, BOOTSTRAP_ADMIN_PHONE and BOOTSTRAP_ADMIN_NAME in the environment.",
  );
  process.exitCode = 1;
} else {
  try {
    const result = await bootstrapSuperAdmin({ token, phone, name });
    console.log(`Super Admin ready. User ID: ${result.userId}. Sign in with the phone number using a one-time login code.`);
  } catch (error) {
    const err = error as { message?: string; code?: string };
    console.error(`Bootstrap failed${err.code ? ` [${err.code}]` : ""}: ${err.message ?? "Unknown error"}`);
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
