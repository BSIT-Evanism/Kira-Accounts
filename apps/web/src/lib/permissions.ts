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

export function getPrimaryRoleLabel(role: string | null | undefined): KiraRole {
  const roles = parseRoleList(role);
  if (roles.includes("admin")) {
    return "admin";
  }
  if (roles.includes("moderator")) {
    return "moderator";
  }
  if (roles.includes("partner")) {
    return "partner";
  }
  return "user";
}
