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

const { runMigrations } = await import("../src/migrate");
const { runSeed } = await import("../src/seed");
const { closePool } = await import("../src/db");

try {
  const migrations = await runMigrations();
  console.log(`Migrations applied: ${migrations.applied.length}, already applied: ${migrations.skipped.length}`);
  const summary = await runSeed();
  console.log("Seed complete:", JSON.stringify(summary));
} catch (error) {
  console.error(`Seed failed: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await closePool();
}
