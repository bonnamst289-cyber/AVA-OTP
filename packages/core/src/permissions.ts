export const ROLE_IDS = {
  SUPER_ADMIN: "super_admin",
  ADMIN: "admin",
  SUPPORT_AGENT: "support_agent",
  FINANCE_MANAGER: "finance_manager",
  TECHNICAL_MANAGER: "technical_manager",
  DEVELOPER: "developer",
} as const;

export type RoleId = (typeof ROLE_IDS)[keyof typeof ROLE_IDS];

export const ROLE_DEFINITIONS: { id: RoleId; name: string; description: string }[] = [
  { id: "super_admin", name: "Super Admin", description: "Full platform owner with access to every setting, provider credential and audit record." },
  { id: "admin", name: "Admin", description: "Operational administrator for developers, packages, site content and support." },
  { id: "support_agent", name: "Support Agent", description: "Handles support tickets, conversations and developer assistance." },
  { id: "finance_manager", name: "Finance Manager", description: "Manages revenue, expenses, invoices, refunds and reconciliation." },
  { id: "technical_manager", name: "Technical Manager", description: "Monitors providers, queues, API health and technical system settings." },
  { id: "developer", name: "Developer", description: "Customer workspace: projects, API keys, services, billing and support." },
];

export const PERMISSION_DEFINITIONS: { code: string; description: string }[] = [
  // Developer workspace
  { code: "developer.dashboard", description: "Access the developer dashboard" },
  { code: "projects.manage", description: "Create, update, archive and verify projects/domains" },
  { code: "apikeys.manage", description: "Generate, rotate and revoke project API keys" },
  { code: "billing.manage", description: "Purchase, renew and switch service packages" },
  { code: "webhooks.manage", description: "Manage webhook endpoints and deliveries" },
  { code: "campaigns.manage", description: "Create and operate bulk calling campaigns" },
  { code: "chatbot.manage", description: "Manage AI chatbot projects, knowledge and widget keys" },
  { code: "support.request", description: "Create and view own support tickets" },
  // Admin workspace
  { code: "admin.dashboard.view", description: "Access the staff admin workspace" },
  { code: "developers.view", description: "View developer accounts and their resources" },
  { code: "developers.manage", description: "Suspend/activate developers and manage staff accounts" },
  { code: "packages.view", description: "View services, packages and pricing configuration" },
  { code: "packages.manage", description: "Edit packages, duration pricing, credits and limits" },
  { code: "services.manage", description: "Enable/disable services and update service metadata" },
  { code: "providers.view", description: "View provider accounts, health and events" },
  { code: "providers.manage", description: "Configure provider credentials, health checks and payment live mode" },
  { code: "finance.view", description: "View revenue, costs, invoices and reconciliation" },
  { code: "finance.manage", description: "Record expenses, issue refunds and adjust finance records" },
  { code: "support.view", description: "View support tickets and conversations" },
  { code: "support.manage", description: "Reply, assign, resolve and close support tickets" },
  { code: "site.manage", description: "Manage website content, FAQs, blog and announcements" },
  { code: "system.view", description: "View system health, queue and logs" },
  { code: "system.manage", description: "Manage system settings, users' roles, maintenance and audit" },
  { code: "audit.view", description: "View audit logs" },
];

const ALL_PERMISSIONS = PERMISSION_DEFINITIONS.map((p) => p.code);

const DEVELOPER_PERMISSIONS = ALL_PERMISSIONS.filter(
  (p) =>
    p.startsWith("developer.") ||
    ["projects.manage", "apikeys.manage", "billing.manage", "webhooks.manage", "campaigns.manage", "chatbot.manage", "support.request"].includes(p),
);

export const ROLE_PERMISSIONS: Record<RoleId, string[]> = {
  super_admin: ALL_PERMISSIONS,
  admin: [
    "admin.dashboard.view",
    "developers.view",
    "developers.manage",
    "packages.view",
    "packages.manage",
    "services.manage",
    "providers.view",
    "finance.view",
    "support.view",
    "support.manage",
    "site.manage",
    "system.view",
    "audit.view",
  ],
  support_agent: ["admin.dashboard.view", "developers.view", "support.view", "support.manage"],
  finance_manager: ["admin.dashboard.view", "developers.view", "finance.view", "finance.manage", "packages.view", "audit.view"],
  technical_manager: [
    "admin.dashboard.view",
    "developers.view",
    "packages.view",
    "services.manage",
    "providers.view",
    "providers.manage",
    "system.view",
    "system.manage",
    "audit.view",
  ],
  developer: DEVELOPER_PERMISSIONS,
};

export function isStaffRole(roleId: string): boolean {
  return roleId !== ROLE_IDS.DEVELOPER;
}

export function staticPermissionsForRole(roleId: string): string[] {
  return ROLE_PERMISSIONS[roleId as RoleId] ?? [];
}
