import { sql } from "drizzle-orm"
import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core"

import { members, workspaces } from "./auth"

/**
 * Which projects one member sees. A member with no row sees every project (the
 * default, so nothing changes for existing members); a row restricts them to
 * `project_ids`. New projects are never added to a row. Owners and members
 * holding every permission ignore the row. Kept out of `auth.ts`, which
 * `auth:generate` overwrites.
 */
export const memberProjects = pgTable(
  "member_projects",
  {
    memberId: text("member_id")
      .primaryKey()
      .references(() => members.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    projectIds: text("project_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("memberProjects_organizationId_idx").on(table.organizationId),
  ]
)
