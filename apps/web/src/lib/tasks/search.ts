import { isRecord } from "@/lib/is-record"
import {
  parsePriorities,
  parseStatuses,
  serializePriorities,
  serializeStatuses,
} from "@/lib/tasks/view"
import type { TaskPriority, TaskStatus } from "@/lib/tasks/shared"

/** A typed query is never kept past this many characters. */
const QUERY_MAX = 120

/**
 * What the URL of the Trilho holds besides the project and the task: the
 * filters of the list (`status`, `prio`) and its search (`q`), and `all`,
 * which keeps the every-project list on screen while a task of one project is
 * open (`/projects/CAL/14?all=1`).
 */
export type TrilhoSearch = {
  status?: string
  prio?: string
  q?: string
  all?: true
}

/** The search of a typed query: blank is nothing, long is cut. */
export function serializeQuery(query: string): string | undefined {
  return query.trim() === "" ? undefined : query.slice(0, QUERY_MAX)
}

/** Whatever the URL held, as valid search: anything else is dropped. */
export function parseTrilhoSearch(raw: Record<string, unknown>): TrilhoSearch {
  const status = serializeStatuses(parseStatuses(raw.status))
  const prio = serializePriorities(parsePriorities(raw.prio))
  const q = typeof raw.q === "string" ? serializeQuery(raw.q) : undefined
  const all =
    raw.all === true || raw.all === 1 || raw.all === "1" || raw.all === "true"
  return {
    ...(status ? { status } : {}),
    ...(prio ? { prio } : {}),
    ...(q ? { q } : {}),
    ...(all ? { all: true as const } : {}),
  }
}

/** What a route's search says, read loosely (any route of the Trilho). */
export function readTrilhoSearch(search: unknown): {
  statuses: TaskStatus[]
  priorities: TaskPriority[]
  query: string
  all: boolean
} {
  const raw = isRecord(search) ? search : {}
  return {
    statuses: parseStatuses(raw.status),
    priorities: parsePriorities(raw.prio),
    query: typeof raw.q === "string" ? raw.q.slice(0, QUERY_MAX) : "",
    all: raw.all === true,
  }
}

/** The search to carry to the next screen so the list keeps its filters. */
export function keepTrilhoSearch(
  search: ReturnType<typeof readTrilhoSearch>
): TrilhoSearch {
  const status = serializeStatuses(search.statuses)
  const prio = serializePriorities(search.priorities)
  const q = serializeQuery(search.query)
  return {
    ...(status ? { status } : {}),
    ...(prio ? { prio } : {}),
    ...(q ? { q } : {}),
    ...(search.all ? { all: true as const } : {}),
  }
}
