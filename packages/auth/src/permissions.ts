import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";

export const statement = {
  ...defaultStatements,
  eventQr: ["create", "update", "delete", "manage"],
} as const;

export const ac = createAccessControl(statement);

export const adminRole = ac.newRole({
  ...adminAc.statements,
  eventQr: ["create", "update", "delete", "manage"],
});

export const partnerRole = ac.newRole({
  ...userAc.statements,
  eventQr: ["create", "update", "delete"],
});

// Moderator powers live in Kira's own permission checks (access.ts), never in
// Better Auth's admin endpoints.
export const moderatorRole = ac.newRole({
  ...userAc.statements,
  eventQr: [],
});

export const userRole = ac.newRole({
  ...userAc.statements,
  eventQr: [],
});

export const KIRA_ROLES = {
  admin: adminRole,
  moderator: moderatorRole,
  partner: partnerRole,
  user: userRole,
} as const;

export type KiraRole = keyof typeof KIRA_ROLES;

export function parseRoleList(role: string | null | undefined): string[] {
  if (!role) {
    return ["user"];
  }
  return role
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminRole(role: string | null | undefined): boolean {
  return parseRoleList(role).includes("admin");
}
