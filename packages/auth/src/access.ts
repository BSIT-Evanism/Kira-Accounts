import { parseRoleList } from "./permissions";

export const PERMISSIONS = [
  "users.view",
  "users.viewEmail",
  "users.suspend",
  "users.ban",
  "roles.manage",
  "reports.view",
  "reports.resolve",
  "bugs.view",
  "bugs.resolve",
  "spotlight.manage",
  "spotlight.override",
  "announcements.view",
  "announcements.draft",
  "announcements.publish",
  "events.review",
  "events.manage",
  "gacha.view",
  "gacha.manage",
  "oauth.manage",
  "audit.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLES = ["user", "partner", "moderator", "admin"] as const;
export type Role = (typeof ROLES)[number];

/** Admin-role only: never granted to, or removed from, a single person. */
export const FIXED_PERMISSIONS: readonly Permission[] = [
  "roles.manage",
  "oauth.manage",
];

const MODERATOR: readonly Permission[] = [
  "users.view",
  "users.suspend",
  "reports.view",
  "reports.resolve",
  "bugs.view",
  "bugs.resolve",
  "spotlight.manage",
  "announcements.view",
  "announcements.draft",
  "events.review",
  "gacha.view",
];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: PERMISSIONS,
  moderator: MODERATOR,
  partner: [],
  user: [],
};

const RANKS: Record<Role, number> = {
  admin: 3,
  moderator: 2,
  partner: 1,
  user: 0,
};
export const OWNER_RANK = 4;

export interface PermissionGrant {
  allowed: boolean;
  expiresAt: Date | null;
  permission: string;
}

export function primaryRole(role: string | null | undefined): Role {
  const roles = parseRoleList(role);
  return (
    [...ROLES].reverse().find((candidate) => roles.includes(candidate)) ??
    "user"
  );
}

export function roleRank(
  role: string | null | undefined,
  owner = false
): number {
  return owner ? OWNER_RANK : RANKS[primaryRole(role)];
}

/** Role defaults, then per-person changes. Only staff can carry changes. */
export function resolvePermissions({
  grants = [],
  now = new Date(),
  owner = false,
  role,
}: {
  grants?: readonly PermissionGrant[];
  now?: Date;
  owner?: boolean;
  role: string | null | undefined;
}): Set<Permission> {
  if (owner) {
    return new Set(PERMISSIONS);
  }
  const primary = primaryRole(role);
  const result = new Set<Permission>(ROLE_PERMISSIONS[primary]);
  if (RANKS[primary] < RANKS.moderator) {
    return result;
  }
  for (const grant of grants) {
    const permission = grant.permission as Permission;
    const expired = grant.expiresAt !== null && grant.expiresAt <= now;
    if (
      expired ||
      !PERMISSIONS.includes(permission) ||
      FIXED_PERMISSIONS.includes(permission)
    ) {
      continue;
    }
    if (grant.allowed) {
      result.add(permission);
    } else {
      result.delete(permission);
    }
  }
  return result;
}
