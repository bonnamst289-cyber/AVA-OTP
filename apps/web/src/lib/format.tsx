export function formatMoney(amount: number | string | null | undefined, currency = "BDT"): string {
  const value = Number(amount ?? 0);
  if (!Number.isFinite(value)) return "—";
  try {
    return new Intl.NumberFormat("en-BD", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

export function formatNumber(value: number | string | null | undefined): string {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric)) return "0";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(numeric);
}

export function formatDate(value: string | Date | null | undefined, withTime = false): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

export function titleCase(value: string | null | undefined): string {
  if (!value) return "—";
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const TONE_CLASSES: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
  red: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
  amber: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
  blue: "bg-sky-50 text-sky-700 ring-1 ring-sky-200",
  slate: "bg-slate-100 text-slate-700 ring-1 ring-slate-200",
  purple: "bg-violet-50 text-violet-700 ring-1 ring-violet-200",
  teal: "bg-teal-50 text-teal-700 ring-1 ring-teal-200",
};

export function statusTone(status: string | null | undefined): string {
  switch ((status ?? "").toLowerCase()) {
    case "active":
    case "completed":
    case "verified":
    case "sent":
    case "delivered":
    case "answered":
    case "success":
    case "published":
    case "processed":
    case "healthy":
    case "open":
    case "running":
    case "paid":
      return "green";
    case "failed":
    case "dead":
    case "rejected":
    case "cancelled":
    case "canceled":
    case "suspended":
    case "unhealthy":
    case "disabled":
    case "declined":
      return "red";
    case "pending":
    case "queued":
    case "processing":
    case "configuration_required":
    case "waiting_customer":
    case "in_progress":
    case "submitted":
    case "paused":
    case "draft":
    case "past_due":
      return "amber";
    case "escalated":
    case "urgent":
    case "high":
      return "purple";
    case "handed_over":
    case "scheduled":
      return "blue";
    default:
      return "slate";
  }
}

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const tone = TONE_CLASSES[statusTone(status)];
  return <span className={`badge ${tone}`}>{titleCase(status ?? "unknown")}</span>;
}

export function compactUuid(id: string | null | undefined): string {
  if (!id) return "—";
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

export function relativeTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  const diff = Date.now() - date.getTime();
  if (!Number.isFinite(diff)) return "—";
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return formatDate(date);
}
