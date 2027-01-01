import {
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

export const staffGrant = pgTable(
  "staff_grant",
  {
    allowed: boolean("allowed").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    expiresAt: timestamp("expires_at"),
    grantedBy: text("granted_by").references(() => user.id, {
      onDelete: "set null",
    }),
    permission: text("permission").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.userId, table.permission] })]
);

export const staffAuditLog = pgTable(
  "staff_audit_log",
  {
    action: text("action").notNull(),
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    reason: text("reason"),
    targetUserId: text("target_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    index("staff_audit_created_idx").on(table.createdAt.desc()),
    index("staff_audit_target_idx").on(table.targetUserId),
  ]
);
