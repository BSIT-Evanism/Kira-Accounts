import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";

export type CreatorRole =
  | "coser"
  | "photographer"
  | "mua"
  | "wig_stylist"
  | "prop_maker"
  | "videographer"
  | "handler";

/**
 * Read-only subset of Kira-v2's `bento_page` table used for OIDC profile claims
 * (`name`, `picture`, `preferred_username`, `https://kira.pics/role`,
 * `https://kira.pics/profile`). Schema is owned by Kira-v2.
 */
export const bentoPage = pgTable("bento_page", {
  avatarUrl: text("avatar_url"),
  coserName: text("coser_name"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  isPublic: boolean("is_public").notNull().default(false),
  role: text("role").$type<CreatorRole>().notNull().default("coser"),
  slug: text("slug").unique(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
});
