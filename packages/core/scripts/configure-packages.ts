import "dotenv/config";
import { closePool, dbExec, dbOne, stableUuid } from "../src";
import { DURATIONS, SERVICE_SEED, TIERS } from "../src/seed-data";

interface TierPlan {
  currency: "BDT" | "USD";
  monthlyPrice: number;
  monthlyCredits: number;
  rateLimitPerMinute: number;
  maxProjects: number;
  maxConcurrentJobs: number;
  monthlyTokenLimit: number | null;
}

const REFERENCE_PLANS: Record<string, Record<(typeof TIERS)[number]["id"], TierPlan>> = {
  email_otp: {
    basic: { currency: "BDT", monthlyPrice: 2000, monthlyCredits: 5000, rateLimitPerMinute: 30, maxProjects: 2, maxConcurrentJobs: 2, monthlyTokenLimit: null },
    premium: { currency: "BDT", monthlyPrice: 6000, monthlyCredits: 15000, rateLimitPerMinute: 60, maxProjects: 5, maxConcurrentJobs: 5, monthlyTokenLimit: null },
    advanced: { currency: "BDT", monthlyPrice: 20000, monthlyCredits: 50000, rateLimitPerMinute: 120, maxProjects: 15, maxConcurrentJobs: 10, monthlyTokenLimit: null },
  },
  sms_otp: {
    basic: { currency: "BDT", monthlyPrice: 2000, monthlyCredits: 5000, rateLimitPerMinute: 30, maxProjects: 2, maxConcurrentJobs: 2, monthlyTokenLimit: null },
    premium: { currency: "BDT", monthlyPrice: 6000, monthlyCredits: 15000, rateLimitPerMinute: 60, maxProjects: 5, maxConcurrentJobs: 5, monthlyTokenLimit: null },
    advanced: { currency: "BDT", monthlyPrice: 20000, monthlyCredits: 50000, rateLimitPerMinute: 120, maxProjects: 15, maxConcurrentJobs: 10, monthlyTokenLimit: null },
  },
  calling_otp: {
    basic: { currency: "BDT", monthlyPrice: 1000, monthlyCredits: 1000, rateLimitPerMinute: 15, maxProjects: 2, maxConcurrentJobs: 2, monthlyTokenLimit: null },
    premium: { currency: "BDT", monthlyPrice: 5000, monthlyCredits: 5000, rateLimitPerMinute: 30, maxProjects: 5, maxConcurrentJobs: 5, monthlyTokenLimit: null },
    advanced: { currency: "BDT", monthlyPrice: 15000, monthlyCredits: 15000, rateLimitPerMinute: 60, maxProjects: 15, maxConcurrentJobs: 10, monthlyTokenLimit: null },
  },
  bulk_calling: {
    basic: { currency: "BDT", monthlyPrice: 1000, monthlyCredits: 1000, rateLimitPerMinute: 20, maxProjects: 2, maxConcurrentJobs: 2, monthlyTokenLimit: null },
    premium: { currency: "BDT", monthlyPrice: 5000, monthlyCredits: 5000, rateLimitPerMinute: 60, maxProjects: 5, maxConcurrentJobs: 5, monthlyTokenLimit: null },
    advanced: { currency: "BDT", monthlyPrice: 15000, monthlyCredits: 15000, rateLimitPerMinute: 120, maxProjects: 15, maxConcurrentJobs: 10, monthlyTokenLimit: null },
  },
  ai_chatbot: {
    basic: { currency: "USD", monthlyPrice: 10, monthlyCredits: 100, rateLimitPerMinute: 20, maxProjects: 1, maxConcurrentJobs: 2, monthlyTokenLimit: 100000 },
    premium: { currency: "USD", monthlyPrice: 25, monthlyCredits: 300, rateLimitPerMinute: 60, maxProjects: 3, maxConcurrentJobs: 5, monthlyTokenLimit: 300000 },
    advanced: { currency: "USD", monthlyPrice: 50, monthlyCredits: 750, rateLimitPerMinute: 120, maxProjects: 10, maxConcurrentJobs: 10, monthlyTokenLimit: 750000 },
  },
};

async function main() {
  let packagesUpdated = 0;
  let durationsUpdated = 0;

  for (const service of SERVICE_SEED) {
    for (const tier of TIERS) {
      const packageId = stableUuid("package", `${service.id}:${tier.id}`);
      const existing = await dbOne<{ id: string }>("SELECT id FROM packages WHERE id = ? LIMIT 1", [packageId]);
      if (!existing) {
        throw new Error(`Package ${service.id}:${tier.id} not found. Run 'npm run db:setup' first.`);
      }

      const plan = REFERENCE_PLANS[service.id][tier.id];
      await dbExec("UPDATE packages SET is_active = 1, purchase_enabled = 1 WHERE id = ?", [packageId]);
      packagesUpdated += 1;

      for (const duration of DURATIONS) {
        const durationId = stableUuid("duration", `${service.id}:${tier.id}:${duration.months}`);
        const months = duration.months;
        const price = plan.monthlyPrice * months;
        const credits = plan.monthlyCredits * months;
        const tokenLimit = plan.monthlyTokenLimit === null ? null : plan.monthlyTokenLimit * months;
        const apiLimit = credits * 2;

        await dbExec(
          `UPDATE package_durations
           SET price = ?,
               currency = ?,
               credits = ?,
               usage_limit = ?,
               api_limit = ?,
               rate_limit_per_minute = ?,
               max_projects = ?,
               max_concurrent_jobs = ?,
               token_limit = ?,
               is_active = 1,
               purchase_enabled = 1
           WHERE id = ?`,
          [
            price,
            plan.currency,
            credits,
            credits,
            apiLimit,
            plan.rateLimitPerMinute,
            plan.maxProjects,
            plan.maxConcurrentJobs,
            tokenLimit,
            durationId,
          ],
        );
        durationsUpdated += 1;
      }
    }
  }

  console.log(`Configured ${packagesUpdated} package tiers and ${durationsUpdated} duration options using reference defaults.`);
}

main()
  .catch((error) => {
    console.error("Failed to configure packages:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
