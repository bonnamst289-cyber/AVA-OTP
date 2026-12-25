import { withTransaction, type DbExecutor } from "./db";
import { stableUuid } from "./crypto";
import { PERMISSION_DEFINITIONS, ROLE_DEFINITIONS, ROLE_PERMISSIONS } from "./permissions";
import {
  ANNOUNCEMENT_SEED,
  DURATIONS,
  FAQ_SEED,
  PACKAGE_FEATURES,
  SERVICE_SEED,
  SITE_CONTENT_SEED,
  TIERS,
} from "./seed-data";
import { DEFAULT_SETTINGS } from "./settings";

export interface SeedSummary {
  services: number;
  packages: number;
  durations: number;
  roles: number;
  permissions: number;
  faqs: number;
  sitePages: number;
  announcements: number;
}

const PROVIDERS = [
  { type: "smtp", key: "smtp_default", name: "SMTP Email (Primary)", status: "configuration_required", isDefault: 1 },
  { type: "sms", key: "bulksmsbd", name: "BulkSMSBD", status: "configuration_required", isDefault: 1 },
  { type: "sms", key: "mock_sms", name: "Mock SMS (development only)", status: "active", isDefault: 0 },
  { type: "voice", key: "mock_voice", name: "Mock Voice (development only)", status: "active", isDefault: 1 },
  { type: "voice", key: "agni_voice", name: "Agni Systems Voice", status: "configuration_required", isDefault: 0 },
  { type: "ai", key: "mock_ai", name: "Mock AI (development only)", status: "active", isDefault: 1 },
  { type: "ai", key: "openai", name: "OpenAI-compatible Chat Completions", status: "configuration_required", isDefault: 0 },
  { type: "ai", key: "gemini", name: "Google Gemini", status: "configuration_required", isDefault: 0 },
  { type: "ai", key: "anthropic", name: "Anthropic Claude", status: "configuration_required", isDefault: 0 },
  { type: "payment", key: "mock_gateway", name: "Mock Payment Gateway (development only)", status: "active", isDefault: 1 },
  { type: "payment", key: "uddoktapay", name: "UddoktaPay", status: "configuration_required", isDefault: 0 },
];

export async function runSeed(): Promise<SeedSummary> {
  return withTransaction(async (conn) => {
    const exec = (sql: string, params: unknown[]) => (conn as unknown as DbExecutor).query(sql, params);

    for (const role of ROLE_DEFINITIONS) {
      await exec("INSERT IGNORE INTO roles (id, name, description) VALUES (?, ?, ?)", [role.id, role.name, role.description]);
    }
    for (const permission of PERMISSION_DEFINITIONS) {
      await exec("INSERT IGNORE INTO permissions (code, description) VALUES (?, ?)", [permission.code, permission.description]);
    }
    const permRows = (await exec("SELECT id, code FROM permissions", []))[0] as { id: number; code: string }[];
    const permByCode = new Map(permRows.map((p) => [p.code, p.id]));
    for (const [roleId, codes] of Object.entries(ROLE_PERMISSIONS)) {
      for (const code of codes) {
        const permissionId = permByCode.get(code);
        if (permissionId) {
          await exec("INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)", [roleId, permissionId]);
        }
      }
    }

    for (const service of SERVICE_SEED) {
      await exec(
        `INSERT IGNORE INTO services (id, name_en, name_bn, tagline_en, tagline_bn, description_en, description_bn, icon, unit_label, status, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
        [
          service.id, service.nameEn, service.nameBn, service.taglineEn, service.taglineBn,
          service.descriptionEn, service.descriptionBn, service.icon, service.unitLabel, service.sortOrder,
        ],
      );
    }

    let packageCount = 0;
    let durationCount = 0;
    for (const service of SERVICE_SEED) {
      for (const tier of TIERS) {
        const packageId = stableUuid("package", `${service.id}:${tier.id}`);
        packageCount += 1;
        const descriptionEn = `${tier.nameEn} ${service.nameEn} package. Configure pricing, credits, limits and purchase availability in Super Admin before selling.`;
        const descriptionBn = `${service.nameBn} ${tier.nameBn} প্যাকেজ। বিক্রয়ের আগে সুপার অ্যাডমিন থেকে মূল্য, ক্রেডিট ও লিমিট কনফিগার করুন।`;
        await exec(
          `INSERT IGNORE INTO packages (id, service_id, tier, name_en, name_bn, description_en, description_bn, features, is_active, purchase_enabled, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), 1, 0, ?)`,
          [
            packageId, service.id, tier.id,
            `${service.nameEn} ${tier.nameEn}`, `${service.nameBn} ${tier.nameBn}`,
            descriptionEn, descriptionBn, JSON.stringify(PACKAGE_FEATURES[service.id]?.[tier.id] ?? []), tier.sortOrder,
          ],
        );
        const currency = service.id === "ai_chatbot" ? "USD" : "BDT";
        for (const duration of DURATIONS) {
          const durationId = stableUuid("duration", `${service.id}:${tier.id}:${duration.months}`);
          durationCount += 1;
          await exec(
            `INSERT IGNORE INTO package_durations
             (id, package_id, duration_months, price, currency, credits, usage_limit, api_limit, rate_limit_per_minute, max_projects, max_concurrent_jobs, token_limit, is_active, purchase_enabled, sort_order)
             VALUES (?, ?, ?, NULL, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 1, 0, ?)`,
            [durationId, packageId, duration.months, currency, duration.sortOrder],
          );
        }
      }
    }

    for (const provider of PROVIDERS) {
      const id = stableUuid("provider", `${provider.type}:${provider.key}`);
      await exec(
        `INSERT IGNORE INTO provider_accounts (id, provider_type, provider_key, name, status, is_default, config_public)
         VALUES (?, ?, ?, ?, ?, ?, CAST(? AS JSON))`,
        [id, provider.type, provider.key, provider.name, provider.status, provider.isDefault, JSON.stringify({})],
      );
    }

    for (const setting of DEFAULT_SETTINGS) {
      await exec(
        "INSERT IGNORE INTO system_settings (setting_key, value_json, description) VALUES (?, CAST(? AS JSON), ?)",
        [setting.key, JSON.stringify(setting.value), setting.description],
      );
    }

    for (const page of SITE_CONTENT_SEED) {
      await exec(
        `INSERT IGNORE INTO site_content (id, slug, title, content, meta_title, meta_description, status)
         VALUES (?, ?, ?, CAST(? AS JSON), ?, ?, 'published')`,
        [stableUuid("site", page.slug), page.slug, page.title, JSON.stringify(page.content), page.metaTitle, page.metaDescription],
      );
    }

    let faqCount = 0;
    for (const faq of FAQ_SEED) {
      faqCount += 1;
      await exec(
        `INSERT IGNORE INTO faqs (id, question, answer, category, language, sort_order, status)
         VALUES (?, ?, ?, ?, 'en', ?, 'published')`,
        [stableUuid("faq", `${faq.sortOrder}:${faq.question}`), faq.question, faq.answer, faq.category, faq.sortOrder],
      );
    }

    for (const item of ANNOUNCEMENT_SEED) {
      await exec(
        `INSERT IGNORE INTO announcements (id, title, slug, excerpt, body, category, status, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW(3))`,
        [stableUuid("announcement", item.slug), item.title, item.slug, item.excerpt, item.body, item.category, item.status],
      );
    }

    return {
      services: SERVICE_SEED.length,
      packages: packageCount,
      durations: durationCount,
      roles: ROLE_DEFINITIONS.length,
      permissions: PERMISSION_DEFINITIONS.length,
      faqs: faqCount,
      sitePages: SITE_CONTENT_SEED.length,
      announcements: ANNOUNCEMENT_SEED.length,
    };
  });
}
