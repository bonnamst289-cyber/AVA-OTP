import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const BD_MOBILE = /^\+8801[3-9]\d{8}$/;
const E164 = /^\+[1-9]\d{7,14}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type PhoneCountry = "BD";

/**
 * Normalizes a phone number to E.164. Bangladesh (+880) is the default country.
 * Returns null when the input cannot be validated.
 */
export function normalizePhone(input: string, defaultCountry: PhoneCountry = "BD"): string | null {
  if (typeof input !== "string") return null;
  let value = input.trim().replace(/[\s\-().]/g, "");
  if (!value) return null;

  if (value.startsWith("00")) value = `+${value.slice(2)}`;

  if (value.startsWith("+")) {
    if (!/^\+[1-9]\d{7,14}$/.test(value)) return null;
    if (value.startsWith("+880") || value.startsWith("+88")) {
      const bd = value.startsWith("+88") && !value.startsWith("+880") ? `+880${value.slice(3)}` : value;
      return BD_MOBILE.test(bd) ? bd : null;
    }
    return E164.test(value) ? value : null;
  }

  const digits = value.replace(/\D/g, "");
  if (defaultCountry === "BD") {
    if (digits.startsWith("880")) {
      const normalized = `+${digits}`;
      return BD_MOBILE.test(normalized) ? normalized : null;
    }
    if (digits.startsWith("0")) {
      const normalized = `+88${digits}`;
      return BD_MOBILE.test(normalized) ? normalized : null;
    }
    if (digits.startsWith("1") && digits.length === 10) {
      const normalized = `+880${digits}`;
      return BD_MOBILE.test(normalized) ? normalized : null;
    }
    return null;
  }
  return E164.test(`+${digits}`) ? `+${digits}` : null;
}

export function normalizeEmail(input: string): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim().toLowerCase();
  if (value.length > 254 || !EMAIL.test(value)) return null;
  return value;
}

export function maskPhone(phone: string): string {
  if (phone.length <= 4) return "****";
  return `${phone.slice(0, 4)}${"*".repeat(Math.max(0, phone.length - 7))}${phone.slice(-3)}`;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "****";
  const visible = local.slice(0, 2);
  return `${visible}${"*".repeat(Math.max(1, local.length - 2))}@${domain}`;
}

/* ───────────────────────── Domains & URL safety ───────────────────────── */

export function normalizeDomain(input: string): string | null {
  if (typeof input !== "string") return null;
  let value = input.trim().toLowerCase();
  if (!value) return null;
  try {
    if (value.includes("://")) {
      const url = new URL(value);
      value = url.hostname;
    } else {
      value = value.split("/")[0].split(":")[0];
    }
  } catch {
    return null;
  }
  value = value.replace(/\.$/, "");
  if (value.length > 253 || value.length < 4) return null;
  if (isIP(value) || value === "localhost") return null;
  const labels = value.split(".");
  if (labels.length < 2) return null;
  if (!labels.every((l) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return null;
  if (/^\d+$/.test(labels[labels.length - 1])) return null;
  return value;
}

/** Host is allowed for a registered domain (exact or any subdomain). */
export function domainMatches(host: string, registeredDomain: string): boolean {
  const h = host.toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  const d = registeredDomain.toLowerCase().replace(/\.$/, "");
  if (!d) return false;
  return h === d || h.endsWith(`.${d}`);
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function isPrivateIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) {
    const ip = address.toLowerCase();
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) return true;
    const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIpv4(mapped[1]);
    return false;
  }
  return true;
}

/**
 * Validates a user-supplied outbound URL and ensures every resolved address is public.
 * Used before webhook delivery and domain verification fetches to mitigate SSRF.
 */
export async function assertPublicHttpUrl(
  raw: string,
  options: { allowHttp?: boolean; resolveDns?: boolean } = {},
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid URL");
  }
  const protocolOk = url.protocol === "https:" || (options.allowHttp === true && url.protocol === "http:");
  if (!protocolOk) throw new Error("Only HTTPS URLs are allowed");
  if (url.username || url.password) throw new Error("URLs with embedded credentials are not allowed");
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Local hostnames are not allowed");
  }
  const literal = host.replace(/^\[|\]$/g, "");
  if (isIP(literal)) {
    if (isPrivateIp(literal)) throw new Error("Private network addresses are not allowed");
    return url;
  }
  if (options.resolveDns !== false) {
    let addresses: { address: string; family: number }[];
    try {
      addresses = await lookup(host, { all: true, verbatim: true });
    } catch {
      throw new Error("Host could not be resolved");
    }
    if (addresses.length === 0) throw new Error("Host could not be resolved");
    for (const entry of addresses) {
      if (isPrivateIp(entry.address)) throw new Error("Host resolves to a private network address");
    }
  }
  return url;
}

export function sanitizeText(input: string, maxLength = 500): string {
  // Strip control characters except newline and tab, then trim.
  // eslint-disable-next-line no-control-regex
  const cleaned = input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  return cleaned.slice(0, maxLength);
}
