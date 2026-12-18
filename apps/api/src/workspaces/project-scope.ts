import { inArray, sql, type SQL } from "drizzle-orm"
import type { PgColumn } from "drizzle-orm/pg-core"

/**
 * The projects someone may see: the ids they are limited to, or null for every
 * project. Owners and members holding every permission are null; an agent key has its owner's.
 * Every read and write of project or task data takes one, so a path cannot
 * forget the rule (the compiler asks for it).
 */
export type ProjectScope = readonly string[] | null

export const ALL_PROJECTS: ProjectScope = null

/** The `where` part that keeps rows of the scope (undefined: no limit). */
export function scopeCondition(
  column: PgColumn,
  scope: ProjectScope
): SQL | undefined {
  if (scope === null) return undefined
  return scope.length === 0 ? sql`false` : inArray(column, [...scope])
}
