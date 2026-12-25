import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";

// Load .env.local then .env from the project root and current package directory.
for (const candidate of [
  resolve(process.cwd(), ".env.local"),
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env.local"),
  resolve(process.cwd(), "../../.env"),
]) {
  if (existsSync(candidate)) config({ path: candidate, override: false, quiet: true });
}

const { runMigrations } = await import("../src/migrate");
const { closePool } = await import("../src/db");

try {
  const result = await runMigrations();
  if (result.applied.length > 0) {
    console.log(`Applied migrations: ${result.applied.join(", ")}`);
  } else {
    console.log("Database is up to date. No pending migrations.");
  }
  if (result.skipped.length > 0) console.log(`Already applied: ${result.skipped.length}`);
} catch (error) {
  console.error(`Migration failed: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await closePool();
}
