import type { Auth } from "@accounts-kira/auth";
import {
  type Permission,
  resolvePermissions,
  roleRank,
} from "@accounts-kira/auth/access";
import type { Database } from "@accounts-kira/db";
import { staffAuditLog, staffGrant } from "@accounts-kira/db/schema/staff";
import { eq } from "drizzle-orm";
import type { SessionReader } from "./request-session";

export interface StaffSubject {
  email: string;
  emailVerified?: boolean | null;
  id: string;
  role?: string | null;
}

type AuthSession = Awaited<ReturnType<Auth["api"]["getSession"]>>;
type SessionUser = NonNullable<AuthSession>["user"];

export function createStaffAccess({
  adminEmails,
  db,
  sessions,
}: {
  adminEmails?: string;
  db: Database;
  sessions: SessionReader<AuthSession>;
}) {
  const ownerEmails = new Set(
    (adminEmails ?? process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  );

  /** Owners come from the environment, so nobody can appoint one from the app. */
  function isOwner(subject: StaffSubject): boolean {
    if (!subject.emailVerified) {
      return false;
    }
    return ownerEmails.has(subject.email.toLowerCase());
  }

  async function getStaff(subject: StaffSubject) {
    const owner = isOwner(subject);
    const grants = await db
      .select()
      .from(staffGrant)
      .where(eq(staffGrant.userId, subject.id));
    return {
      grants,
      owner,
      permissions: resolvePermissions({ grants, owner, role: subject.role }),
      rank: roleRank(subject.role, owner),
    };
  }

  async function can(
    subject: StaffSubject,
    permission: Permission
  ): Promise<boolean> {
    const staff = await getStaff(subject);
    return staff.permissions.has(permission);
  }

  type PermissionCheck =
    | { error: string; status: 401 | 403 }
    | { staff: Awaited<ReturnType<typeof getStaff>>; user: SessionUser };

  async function requirePermission(
    request: Request,
    permission: Permission
  ): Promise<PermissionCheck> {
    const session = await sessions.get(request);
    if (!session?.user) {
      return { error: "Unauthorized", status: 401 as const };
    }
    const staff = await getStaff(session.user);
    if (!staff.permissions.has(permission)) {
      return {
        error: "You don't have access to this.",
        status: 403 as const,
      };
    }
    return { staff, user: session.user };
  }

  async function audit(entry: {
    action: string;
    actorUserId: string;
    meta?: Record<string, unknown>;
    reason?: string;
    targetUserId?: string;
  }): Promise<void> {
    await db.insert(staffAuditLog).values(entry);
  }

  return {
    audit,
    can,
    getStaff,
    isOwner,
    requirePermission,
  };
}

export type StaffAccess = ReturnType<typeof createStaffAccess>;
