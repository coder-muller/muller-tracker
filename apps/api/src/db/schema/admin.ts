import { sql } from "drizzle-orm"
import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core"

import type { AdminAuditDetails } from "../../admin/shared"
import { users } from "./auth"

/**
 * What platform admins did to accounts, append-only and kept forever. Apart
 * from the spaces' `audit_log`: it belongs to no space, and no space member
 * ever reads it. The target has no foreign key, so the entry outlives a
 * removed account; its name and masked e-mail are copied in for that reason.
 */
export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorName: text("actor_name").notNull(),
    /** A `user.action` code; see `ADMIN_ACTIONS`. */
    action: text("action").notNull(),
    targetId: text("target_id").notNull(),
    targetLabel: text("target_label").notNull(),
    details: jsonb("details")
      .$type<AdminAuditDetails>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("adminAuditLog_createdAt_idx").on(table.createdAt, table.id),
    index("adminAuditLog_targetId_createdAt_idx").on(
      table.targetId,
      table.createdAt
    ),
  ]
)
