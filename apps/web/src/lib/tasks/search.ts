import { isRecord } from "@/lib/is-record"
import { parseStatuses, serializeStatuses } from "@/lib/tasks/view"
import type { TaskStatus } from "@/lib/tasks/shared"

/**
 * What the URL of the Trilho holds besides the project and the task: the
 * status chips, and `all`, which keeps the every-project list on screen while
 * a task of one project is open (`/projects/CAL/14?all=1`).
 */
export type TrilhoSearch = {
  status?: string
  all?: true
}

/** Whatever the URL held, as valid search: anything else is dropped. */
export function parseTrilhoSearch(raw: Record<string, unknown>): TrilhoSearch {
  const statuses = parseStatuses(raw.status)
  const status = serializeStatuses(statuses)
  const all =
    raw.all === true || raw.all === 1 || raw.all === "1" || raw.all === "true"
  return {
    ...(status ? { status } : {}),
    ...(all ? { all: true as const } : {}),
  }
}

/** What a route's search says, read loosely (any route of the Trilho). */
export function readTrilhoSearch(search: unknown): {
  statuses: TaskStatus[]
  all: boolean
} {
  const raw = isRecord(search) ? search : {}
  return { statuses: parseStatuses(raw.status), all: raw.all === true }
}
