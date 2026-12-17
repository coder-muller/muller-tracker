import { sql } from "drizzle-orm"
import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core"

import type { PermissionMap } from "../../workspaces/shared"
import { members, workspaces } from "./auth"

/**
 * What one member may do in a workspace, apart from the fixed owner (who needs
 * no row). A member with no row is "Básico": no permissions. Kept out of
 * `auth.ts`, which `auth:generate` overwrites.
 */
export const memberAccess = pgTable(
  "member_access",
  {
    memberId: text("member_id")
      .primaryKey()
      .references(() => members.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** The permission catalog entries held; sanitized again on every read. */
    permissions: jsonb("permissions")
      .$type<PermissionMap>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [index("memberAccess_organizationId_idx").on(table.organizationId)]
)
