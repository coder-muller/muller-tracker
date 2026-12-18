import { sql } from "drizzle-orm"
import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core"

import type { AuditDetails } from "../../audit/shared"
import type { AgentAvatar } from "../../tasks/shared"
import { users, workspaces } from "./auth"

/**
 * The workspace's append-only audit log, kept forever. The risk of an action is
 * deliberately not a column: it lives in code (`AUDIT_ACTIONS`) so it can be
 * retuned without a backfill. `action` has no check constraint for the same
 * reason: a new action needs no migration.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    actorId: text("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** The actor's name when it happened, so the log reads after an account is gone. */
    actorName: text("actor_name"),
    /** Set when an agent acted through its key (then `actorId` is null). */
    actorKeyId: text("actor_key_id"),
    /** How that agent looked when it happened. */
    actorAvatar: jsonb("actor_avatar").$type<AgentAvatar>(),
    /** A `domain.action` code; see `AUDIT_ACTIONS`. */
    action: text("action").notNull(),
    targetId: text("target_id"),
    targetLabel: text("target_label"),
    details: jsonb("details")
      .$type<AuditDetails>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    // Keyset paging, newest first.
    index("auditLog_organizationId_createdAt_idx").on(
      table.organizationId,
      table.createdAt,
      table.id
    ),
    index("auditLog_organizationId_action_createdAt_idx").on(
      table.organizationId,
      table.action,
      table.createdAt
    ),
    index("auditLog_organizationId_actorId_createdAt_idx").on(
      table.organizationId,
      table.actorId,
      table.createdAt
    ),
    index("auditLog_organizationId_actorKeyId_createdAt_idx").on(
      table.organizationId,
      table.actorKeyId,
      table.createdAt
    ),
  ]
)

/**
 * The data behind an audit entry, kept apart from `audit_log` so the list
 * query never reads it: 1:1 by primary key, fetched on demand, and absent
 * when there is nothing to store. `before` holds the full record of a delete
 * (or the changed fields of an update); `after` the full record of a create
 * (or the changed fields of an update). Append-only like the log, it goes
 * away only with its entry. Both columns are lz4-compressed where the server
 * supports it (see the migration).
 */
export const auditSnapshot = pgTable("audit_snapshot", {
  auditId: text("audit_id")
    .primaryKey()
    .references(() => auditLog.id, { onDelete: "cascade" }),
  before: jsonb("before").$type<Record<string, unknown>>(),
  after: jsonb("after").$type<Record<string, unknown>>(),
})
