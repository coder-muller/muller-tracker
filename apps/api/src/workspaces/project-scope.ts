import { inArray, sql, type SQL } from "drizzle-orm"
import type { PgColumn } from "drizzle-orm/pg-core"

/**
 * The projects someone may see: the ids they are limited to, or null for every
 * project. Owners, members holding every permission and agent keys are null.
 * Every read and write of project or task data takes one, so a path cannot
 * forget the rule (the compiler asks for it).
 */
export type ProjectScope = readonly string[] | null

export const ALL_PROJECTS: ProjectScope = null

/** Whether the scope reaches the project. */
export function inScope(scope: ProjectScope, projectId: string) {
  return scope === null || scope.includes(projectId)
}

/** The `where` part that keeps rows of the scope (undefined: no limit). */
export function scopeCondition(
  column: PgColumn,
  scope: ProjectScope
): SQL | undefined {
  if (scope === null) return undefined
  return scope.length === 0 ? sql`false` : inArray(column, [...scope])
}

/** The ids of `candidates` the scope reaches. */
export function narrowToScope(
  scope: ProjectScope,
  candidates: readonly string[]
) {
  return scope === null
    ? [...candidates]
    : candidates.filter((id) => scope.includes(id))
}
