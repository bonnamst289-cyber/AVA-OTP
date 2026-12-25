import {
  DURATIONS,
  PACKAGE_FEATURES,
  SERVICE_SEED,
  TIERS,
  getCatalog,
  type CatalogService,
} from "@ava-otp/core";

/**
 * Commercial reference rates (matching packages/core/scripts/configure-packages.ts 1:1).
 * Shown ONLY as reference preview when MySQL is not connected yet.
 * Live checkout always reads & verifies authoritative prices from MySQL.
 */
const REFERENCE_PLANS: Record<
  string,
  Record<string, { currency: "BDT" | "USD"; monthlyPrice: number; monthlyCredits: number }>
> = {
  email_otp: {
    basic: { currency: "BDT", monthlyPrice: 2000, monthlyCredits: 5000 },
    premium: { currency: "BDT", monthlyPrice: 6000, monthlyCredits: 15000 },
    advanced: { currency: "BDT", monthlyPrice: 20000, monthlyCredits: 50000 },
  },
  sms_otp: {
    basic: { currency: "BDT", monthlyPrice: 2000, monthlyCredits: 5000 },
    premium: { currency: "BDT", monthlyPrice: 6000, monthlyCredits: 15000 },
    advanced: { currency: "BDT", monthlyPrice: 20000, monthlyCredits: 50000 },
  },
  calling_otp: {
    basic: { currency: "BDT", monthlyPrice: 1000, monthlyCredits: 1000 },
    premium: { currency: "BDT", monthlyPrice: 5000, monthlyCredits: 5000 },
    advanced: { currency: "BDT", monthlyPrice: 15000, monthlyCredits: 15000 },
  },
  bulk_calling: {
    basic: { currency: "BDT", monthlyPrice: 1000, monthlyCredits: 1000 },
    premium: { currency: "BDT", monthlyPrice: 5000, monthlyCredits: 5000 },
    advanced: { currency: "BDT", monthlyPrice: 15000, monthlyCredits: 15000 },
  },
  ai_chatbot: {
    basic: { currency: "USD", monthlyPrice: 10, monthlyCredits: 100 },
    premium: { currency: "USD", monthlyPrice: 25, monthlyCredits: 300 },
    advanced: { currency: "USD", monthlyPrice: 50, monthlyCredits: 750 },
  },
};

export function buildReferenceCatalog(): CatalogService[] {
  return SERVICE_SEED.map((svc) => ({
    id: svc.id,
    nameEn: svc.nameEn,
    nameBn: svc.nameBn,
    taglineEn: svc.taglineEn,
    taglineBn: svc.taglineBn,
    descriptionEn: svc.descriptionEn,
    descriptionBn: svc.descriptionBn,
    icon: svc.icon,
    unitLabel: svc.unitLabel,
    status: "active",
    sortOrder: svc.sortOrder,
    purchasable: true,
    packages: TIERS.map((tier) => {
      const packageId = `${svc.id}:${tier.id}`;
      const plan = REFERENCE_PLANS[svc.id][tier.id];
      return {
        id: packageId,
        serviceId: svc.id,
        tier: tier.id,
        nameEn: `${svc.nameEn} ${tier.nameEn}`,
        nameBn: `${svc.nameBn} ${tier.nameBn}`,
        descriptionEn: `${tier.nameEn} tier for ${svc.nameEn}. Independent subscription and credit balance.`,
        descriptionBn: `${svc.nameBn} ${tier.nameBn} প্যাকেজ।`,
        features: PACKAGE_FEATURES[svc.id]?.[tier.id] ?? [],
        isActive: true,
        purchaseEnabled: true,
        sortOrder: tier.sortOrder,
        purchasable: true,
        durations: DURATIONS.map((d) => ({
          id: `${svc.id}:${tier.id}:${d.months}m`,
          packageId,
          durationMonths: d.months,
          price: plan.monthlyPrice * d.months,
          currency: plan.currency,
          credits: plan.monthlyCredits * d.months,
          usageLimit: plan.monthlyCredits * d.months,
          apiLimit: plan.monthlyCredits * d.months * 2,
          rateLimitPerMinute: tier.id === "advanced" ? 120 : tier.id === "premium" ? 60 : 30,
          maxProjects: tier.id === "advanced" ? 15 : tier.id === "premium" ? 5 : 2,
          maxConcurrentJobs: tier.id === "advanced" ? 10 : tier.id === "premium" ? 5 : 2,
          tokenLimit: svc.id === "ai_chatbot" ? plan.monthlyCredits * d.months * 1000 : null,
          isActive: true,
          purchaseEnabled: true,
          configured: true,
          purchasable: true,
        })),
      };
    }),
  }));
}

export async function loadCatalogSafe(): Promise<{ services: CatalogService[]; databaseConnected: boolean }> {
  try {
    const services = await getCatalog();
    if (services.some((s) => s.packages.some((p) => p.durations.some((d) => d.price !== null)))) {
      return { services, databaseConnected: true };
    }
    return { services: buildReferenceCatalog(), databaseConnected: false };
  } catch (error) {
    console.warn("[catalog] showing reference pricing (MySQL not connected):", error instanceof Error ? error.message : error);
    return { services: buildReferenceCatalog(), databaseConnected: false };
  }
}
