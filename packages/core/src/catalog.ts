import { dbExec, dbOne, dbQuery, parseJsonColumn, withTransaction, type DbExecutor } from "./db";
import { writeAudit } from "./audit";
import type { SessionUser } from "./auth";

export class CatalogError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "CatalogError";
    this.status = status;
    this.code = code;
  }
}

export interface CatalogDuration {
  id: string;
  packageId: string;
  durationMonths: number;
  price: number | null;
  currency: string;
  credits: number | null;
  usageLimit: number | null;
  apiLimit: number | null;
  rateLimitPerMinute: number | null;
  maxProjects: number | null;
  maxConcurrentJobs: number | null;
  tokenLimit: number | null;
  isActive: boolean;
  purchaseEnabled: boolean;
  configured: boolean;
  purchasable: boolean;
}

export interface CatalogPackage {
  id: string;
  serviceId: string;
  tier: string;
  nameEn: string;
  nameBn: string | null;
  descriptionEn: string | null;
  descriptionBn: string | null;
  features: string[];
  isActive: boolean;
  purchaseEnabled: boolean;
  sortOrder: number;
  durations: CatalogDuration[];
  purchasable: boolean;
}

export interface CatalogService {
  id: string;
  nameEn: string;
  nameBn: string | null;
  taglineEn: string | null;
  taglineBn: string | null;
  descriptionEn: string | null;
  descriptionBn: string | null;
  icon: string | null;
  unitLabel: string;
  status: string;
  sortOrder: number;
  packages: CatalogPackage[];
  purchasable: boolean;
}

function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeDuration(row: any, packageActive: boolean, serviceActive: boolean): CatalogDuration {
  const price = numOrNull(row.price);
  const credits = numOrNull(row.credits);
  const isActive = Boolean(row.is_active);
  const purchaseEnabled = Boolean(row.purchase_enabled);
  const configured = price !== null && price > 0 && credits !== null && credits > 0;
  return {
    id: row.id,
    packageId: row.package_id,
    durationMonths: Number(row.duration_months),
    price,
    currency: String(row.currency || "BDT"),
    credits,
    usageLimit: numOrNull(row.usage_limit),
    apiLimit: numOrNull(row.api_limit),
    rateLimitPerMinute: numOrNull(row.rate_limit_per_minute),
    maxProjects: numOrNull(row.max_projects),
    maxConcurrentJobs: numOrNull(row.max_concurrent_jobs),
    tokenLimit: numOrNull(row.token_limit),
    isActive,
    purchaseEnabled,
    configured,
    purchasable: configured && isActive && purchaseEnabled && packageActive && serviceActive,
  };
}

export async function getCatalog(options: { includeInactive?: boolean } = {}): Promise<CatalogService[]> {
  const includeInactive = options.includeInactive === true;
  const services = await dbQuery<any>("SELECT * FROM services ORDER BY sort_order, name_en");
  const packages = await dbQuery<any>("SELECT * FROM packages ORDER BY sort_order, name_en");
  const durations = await dbQuery<any>("SELECT * FROM package_durations ORDER BY duration_months, sort_order");

  const result: CatalogService[] = [];
  for (const service of services) {
    const serviceActive = service.status === "active";
    if (!serviceActive && !includeInactive) continue;
    const servicePackages: CatalogPackage[] = [];
    for (const pkg of packages.filter((p) => p.service_id === service.id)) {
      const pkgActive = Boolean(pkg.is_active);
      if (!pkgActive && !includeInactive) continue;
      const pkgDurations = durations
        .filter((d) => d.package_id === pkg.id)
        .filter((d) => includeInactive || Boolean(d.is_active))
        .map((d) => normalizeDuration(d, pkgActive, serviceActive));
      const pkgPurchaseEnabled = Boolean(pkg.purchase_enabled);
      const pkgPurchasable = serviceActive && pkgActive && pkgPurchaseEnabled && pkgDurations.some((d) => d.purchasable);
      servicePackages.push({
        id: pkg.id,
        serviceId: pkg.service_id,
        tier: pkg.tier,
        nameEn: pkg.name_en,
        nameBn: pkg.name_bn,
        descriptionEn: pkg.description_en,
        descriptionBn: pkg.description_bn,
        features: parseJsonColumn<string[]>(pkg.features, []),
        isActive: pkgActive,
        purchaseEnabled: pkgPurchaseEnabled,
        sortOrder: Number(pkg.sort_order),
        durations: pkgDurations,
        purchasable: pkgPurchasable,
      });
    }
    result.push({
      id: service.id,
      nameEn: service.name_en,
      nameBn: service.name_bn,
      taglineEn: service.tagline_en,
      taglineBn: service.tagline_bn,
      descriptionEn: service.description_en,
      descriptionBn: service.description_bn,
      icon: service.icon,
      unitLabel: service.unit_label,
      status: service.status,
      sortOrder: Number(service.sort_order),
      packages: servicePackages,
      purchasable: servicePackages.some((p) => p.purchasable),
    });
  }
  return result;
}

export async function getDurationForCheckout(durationId: string, executor?: DbExecutor) {
  const row = await dbOne<any>(
    `SELECT d.*, p.service_id AS pkg_service_id, p.tier, p.name_en AS package_name, p.name_bn AS package_name_bn,
            p.is_active AS package_active, p.purchase_enabled AS package_purchase_enabled, p.features AS package_features,
            s.name_en AS service_name, s.name_bn AS service_name_bn, s.status AS service_status, s.unit_label AS service_unit_label,
            s.icon AS service_icon
     FROM package_durations d
     JOIN packages p ON p.id = d.package_id
     JOIN services s ON s.id = p.service_id
     WHERE d.id = ? LIMIT 1`,
    [durationId],
    executor,
  );
  return row;
}

function assertNonNegativeOrNull(value: unknown, field: string, allowNull = true): number | null {
  if (value === null || value === undefined || value === "") {
    if (allowNull) return null;
    throw new CatalogError(400, "INVALID_VALUE", `${field} is required.`);
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new CatalogError(400, "INVALID_VALUE", `${field} must be a non-negative number.`);
  return n;
}

export interface DurationUpdate {
  id: string;
  price?: number | null;
  currency?: string;
  credits?: number | null;
  usageLimit?: number | null;
  apiLimit?: number | null;
  rateLimitPerMinute?: number | null;
  maxProjects?: number | null;
  maxConcurrentJobs?: number | null;
  tokenLimit?: number | null;
  isActive?: boolean;
  purchaseEnabled?: boolean;
}

export interface PackageUpdate {
  nameEn?: string;
  nameBn?: string | null;
  descriptionEn?: string | null;
  descriptionBn?: string | null;
  features?: string[];
  isActive?: boolean;
  purchaseEnabled?: boolean;
  sortOrder?: number;
  durations?: DurationUpdate[];
}

export async function updatePackage(packageId: string, patch: PackageUpdate, actor: SessionUser): Promise<void> {
  await withTransaction(async (conn) => {
    const ex = conn as unknown as DbExecutor;
    const pkg = await dbOne<any>("SELECT * FROM packages WHERE id = ? LIMIT 1 FOR UPDATE", [packageId], ex);
    if (!pkg) throw new CatalogError(404, "PACKAGE_NOT_FOUND", "Package not found.");

    const fields: string[] = [];
    const params: unknown[] = [];
    if (patch.nameEn !== undefined) {
      const value = patch.nameEn.trim();
      if (!value) throw new CatalogError(400, "INVALID_NAME", "Package name is required.");
      fields.push("name_en = ?");
      params.push(value.slice(0, 120));
    }
    if (patch.nameBn !== undefined) {
      fields.push("name_bn = ?");
      params.push(patch.nameBn ? patch.nameBn.trim().slice(0, 160) : null);
    }
    if (patch.descriptionEn !== undefined) {
      fields.push("description_en = ?");
      params.push(patch.descriptionEn ? patch.descriptionEn.trim().slice(0, 500) : null);
    }
    if (patch.descriptionBn !== undefined) {
      fields.push("description_bn = ?");
      params.push(patch.descriptionBn ? patch.descriptionBn.trim().slice(0, 600) : null);
    }
    if (patch.features !== undefined) {
      if (!Array.isArray(patch.features) || patch.features.some((f) => typeof f !== "string")) {
        throw new CatalogError(400, "INVALID_FEATURES", "Features must be a list of strings.");
      }
      fields.push("features = CAST(? AS JSON)");
      params.push(JSON.stringify(patch.features.map((f) => f.trim().slice(0, 160)).filter(Boolean).slice(0, 30)));
    }
    if (patch.isActive !== undefined) {
      fields.push("is_active = ?");
      params.push(patch.isActive ? 1 : 0);
    }
    if (patch.purchaseEnabled !== undefined) {
      fields.push("purchase_enabled = ?");
      params.push(patch.purchaseEnabled ? 1 : 0);
    }
    if (patch.sortOrder !== undefined) {
      fields.push("sort_order = ?");
      params.push(Math.max(0, Math.trunc(Number(patch.sortOrder) || 0)));
    }
    if (fields.length > 0) {
      params.push(packageId);
      await dbExec(`UPDATE packages SET ${fields.join(", ")} WHERE id = ?`, params, ex);
    }

    for (const d of patch.durations ?? []) {
      const existing = await dbOne<any>("SELECT * FROM package_durations WHERE id = ? AND package_id = ? LIMIT 1 FOR UPDATE", [d.id, packageId], ex);
      if (!existing) throw new CatalogError(404, "DURATION_NOT_FOUND", "Package duration option not found for this package.");
      const df: string[] = [];
      const dp: unknown[] = [];
      if (d.price !== undefined) {
        const price = assertNonNegativeOrNull(d.price, "Price");
        if (price !== null && price > 9_999_999_999) throw new CatalogError(400, "INVALID_VALUE", "Price is too large.");
        df.push("price = ?");
        dp.push(price);
      }
      if (d.currency !== undefined) {
        const currency = String(d.currency).trim().toUpperCase();
        if (!/^[A-Z]{3}$/.test(currency)) throw new CatalogError(400, "INVALID_CURRENCY", "Currency must be a 3-letter code (e.g. BDT or USD).");
        df.push("currency = ?");
        dp.push(currency);
      }
      if (d.credits !== undefined) {
        const credits = assertNonNegativeOrNull(d.credits, "Credits");
        if (credits !== null && credits > 9_999_999_999) throw new CatalogError(400, "INVALID_VALUE", "Credits value is too large.");
        df.push("credits = ?");
        dp.push(credits);
      }
      const intMap: [keyof DurationUpdate, string, string][] = [
        ["usageLimit", "usage_limit", "Usage limit"],
        ["apiLimit", "api_limit", "API limit"],
        ["rateLimitPerMinute", "rate_limit_per_minute", "Rate limit"],
        ["maxProjects", "max_projects", "Max projects"],
        ["maxConcurrentJobs", "max_concurrent_jobs", "Max concurrent jobs"],
        ["tokenLimit", "token_limit", "Token limit"],
      ];
      for (const [key, column, label] of intMap) {
        if (d[key] !== undefined) {
          const value = assertNonNegativeOrNull(d[key], label);
          if (value !== null && (!Number.isInteger(value) || value > 4_294_967_295)) {
            throw new CatalogError(400, "INVALID_VALUE", `${label} must be a non-negative integer.`);
          }
          df.push(`${column} = ?`);
          dp.push(value);
        }
      }
      if (d.isActive !== undefined) {
        df.push("is_active = ?");
        dp.push(d.isActive ? 1 : 0);
      }
      if (d.purchaseEnabled !== undefined) {
        df.push("purchase_enabled = ?");
        dp.push(d.purchaseEnabled ? 1 : 0);
      }
      if (df.length > 0) {
        dp.push(d.id);
        await dbExec(`UPDATE package_durations SET ${df.join(", ")} WHERE id = ?`, dp, ex);
      }
    }

    await writeAudit(
      {
        actor,
        action: "package.updated",
        entityType: "package",
        entityId: packageId,
        metadata: {
          packageFields: fields.map((f) => f.split(" =")[0]),
          durations: (patch.durations ?? []).map((d) => ({ id: d.id, fields: Object.keys(d).filter((k) => k !== "id") })),
        },
      },
      ex,
    );
  });
}

export async function updateService(
  serviceId: string,
  patch: { nameEn?: string; nameBn?: string | null; taglineEn?: string | null; taglineBn?: string | null; descriptionEn?: string | null; descriptionBn?: string | null; status?: string; unitLabel?: string; sortOrder?: number },
  actor: SessionUser,
): Promise<void> {
  const existing = await dbOne<any>("SELECT * FROM services WHERE id = ? LIMIT 1", [serviceId]);
  if (!existing) throw new CatalogError(404, "SERVICE_NOT_FOUND", "Service not found.");
  const fields: string[] = [];
  const params: unknown[] = [];
  const setText = (col: string, val: string | null | undefined, max: number) => {
    if (val === undefined) return;
    fields.push(`${col} = ?`);
    params.push(val === null ? null : val.trim().slice(0, max) || null);
  };
  setText("name_en", patch.nameEn, 100);
  setText("name_bn", patch.nameBn, 160);
  setText("tagline_en", patch.taglineEn, 255);
  setText("tagline_bn", patch.taglineBn, 400);
  setText("description_en", patch.descriptionEn, 5000);
  setText("description_bn", patch.descriptionBn, 5000);
  setText("unit_label", patch.unitLabel, 40);
  if (patch.status !== undefined) {
    if (!["active", "disabled"].includes(patch.status)) throw new CatalogError(400, "INVALID_STATUS", "Service status must be active or disabled.");
    fields.push("status = ?");
    params.push(patch.status);
  }
  if (patch.sortOrder !== undefined) {
    fields.push("sort_order = ?");
    params.push(Math.trunc(Number(patch.sortOrder) || 0));
  }
  if (fields.length === 0) return;
  params.push(serviceId);
  await dbExec(`UPDATE services SET ${fields.join(", ")} WHERE id = ?`, params);
  await writeAudit({ actor, action: "service.updated", entityType: "service", entityId: serviceId, metadata: { fields: fields.map((f) => f.split(" =")[0]) } });
}
