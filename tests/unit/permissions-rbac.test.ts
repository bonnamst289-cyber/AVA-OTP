import { describe, expect, it } from "vitest";
import {
  ROLE_DEFINITIONS,
  ROLE_IDS,
  isStaffRole,
  staticPermissionsForRole,
} from "@ava-otp/core";

describe("RBAC roles and permission boundaries", () => {
  it("defines all 6 required platform roles", () => {
    const ids = ROLE_DEFINITIONS.map((r) => r.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        ROLE_IDS.SUPER_ADMIN,
        ROLE_IDS.ADMIN,
        ROLE_IDS.SUPPORT_AGENT,
        ROLE_IDS.FINANCE_MANAGER,
        ROLE_IDS.TECHNICAL_MANAGER,
        ROLE_IDS.DEVELOPER,
      ]),
    );
  });

  it("separates staff roles from developer role", () => {
    expect(isStaffRole(ROLE_IDS.DEVELOPER)).toBe(false);
    expect(isStaffRole(ROLE_IDS.SUPER_ADMIN)).toBe(true);
    expect(isStaffRole(ROLE_IDS.ADMIN)).toBe(true);
    expect(isStaffRole(ROLE_IDS.SUPPORT_AGENT)).toBe(true);
    expect(isStaffRole(ROLE_IDS.FINANCE_MANAGER)).toBe(true);
    expect(isStaffRole(ROLE_IDS.TECHNICAL_MANAGER)).toBe(true);
  });

  it("prevents developer role from holding any admin permissions", () => {
    const devPerms = staticPermissionsForRole(ROLE_IDS.DEVELOPER);
    expect(devPerms).not.toContain("admin.dashboard.view");
    expect(devPerms).not.toContain("providers.manage");
    expect(devPerms).not.toContain("packages.manage");
    expect(devPerms).not.toContain("finance.manage");
    expect(devPerms).not.toContain("system.manage");
  });

  it("scopes specialized staff roles appropriately", () => {
    const support = staticPermissionsForRole(ROLE_IDS.SUPPORT_AGENT);
    expect(support).toContain("support.manage");
    expect(support).not.toContain("providers.manage");
    expect(support).not.toContain("finance.manage");

    const finance = staticPermissionsForRole(ROLE_IDS.FINANCE_MANAGER);
    expect(finance).toContain("finance.manage");
    expect(finance).not.toContain("providers.manage");

    const tech = staticPermissionsForRole(ROLE_IDS.TECHNICAL_MANAGER);
    expect(tech).toContain("providers.manage");
    expect(tech).toContain("system.manage");
    expect(tech).not.toContain("finance.manage");
  });
});
