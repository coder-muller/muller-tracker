import { matchesQuery, type Query } from "@/lib/tasks/query"
import {
  DEFAULT_STATUSES,
  STATUS_ORDER,
  taskCode,
  TASK_PRIORITIES,
  type Project,
  type TaskPriority,
  type TaskRow,
  type TaskStatus,
} from "@/lib/tasks/shared"

/** A project, or every project at once (a view, not a project). */
export type Scope = { kind: "all" } | { kind: "project"; projectId: string }

/**
 * The status filter as the URL holds it: absent is the default, `all` is every
 * status, `none` is none marked, and anything else is the list of statuses.
 */
export function parseStatuses(raw: unknown): TaskStatus[] {
  if (typeof raw !== "string" || raw === "") return [...DEFAULT_STATUSES]
  if (raw === "all") return [...STATUS_ORDER]
  if (raw === "none") return []
  const wanted = new Set(raw.split(","))
  const statuses = STATUS_ORDER.filter((status) => wanted.has(status))
  return statuses.length > 0 ? statuses : [...DEFAULT_STATUSES]
}

/** The search value for a selection, or undefined for the default. */
export function serializeStatuses(
  statuses: readonly TaskStatus[]
): string | undefined {
  if (isDefaultStatuses(statuses)) return undefined
  if (statuses.length === 0) return "none"
  if (statuses.length === STATUS_ORDER.length) return "all"
  return STATUS_ORDER.filter((status) => statuses.includes(status)).join(",")
}

function isDefaultStatuses(statuses: readonly TaskStatus[]) {
  return (
    statuses.length === DEFAULT_STATUSES.length &&
    DEFAULT_STATUSES.every((status) => statuses.includes(status))
  )
}

/** The priority filter as the URL holds it: absent is no filter at all. */
export function parsePriorities(raw: unknown): TaskPriority[] {
  if (typeof raw !== "string" || raw === "") return []
  const wanted = new Set(raw.split(","))
  return TASK_PRIORITIES.filter((priority) => wanted.has(priority))
}

/** The search value for a selection, or undefined for no filter. */
export function serializePriorities(
  priorities: readonly TaskPriority[]
): string | undefined {
  const sorted = TASK_PRIORITIES.filter((priority) =>
    priorities.includes(priority)
  )
  return sorted.length > 0 ? sorted.join(",") : undefined
}

/** Marks or unmarks one status, keeping the list's order. */
export function toggleStatus(
  statuses: readonly TaskStatus[],
  status: TaskStatus
): TaskStatus[] {
  return STATUS_ORDER.filter((item) =>
    item === status ? !statuses.includes(item) : statuses.includes(item)
  )
}

/** Marks or unmarks one priority, keeping the list's order. */
export function togglePriority(
  priorities: readonly TaskPriority[],
  priority: TaskPriority
): TaskPriority[] {
  return TASK_PRIORITIES.filter((item) =>
    item === priority ? !priorities.includes(item) : priorities.includes(item)
  )
}

/** Whether the filters are the ones a fresh list opens with. */
export function isDefaultFilter(
  statuses: readonly TaskStatus[],
  priorities: readonly TaskPriority[]
) {
  return isDefaultStatuses(statuses) && priorities.length === 0
}

/** What the badge on the Filtros button counts: the filters that were changed. */
export function activeFilterCount(
  statuses: readonly TaskStatus[],
  priorities: readonly TaskPriority[]
) {
  return (isDefaultStatuses(statuses) ? 0 : 1) + priorities.length
}

type ListGroup =
  | { type: "status"; status: TaskStatus }
  | { type: "project"; projectId: string }

export type ListItem =
  | { kind: "header"; key: string; group: ListGroup; count: number }
  | { kind: "row"; key: string; row: TaskRow }

export type ListView = {
  items: ListItem[]
  /** The rows in the order J/K walks them. */
  rows: TaskRow[]
}

/** What narrows the list: statuses and priorities marked, and a typed query. */
export type ListFilter = {
  statuses: readonly TaskStatus[]
  /** Empty means any priority. */
  priorities: readonly TaskPriority[]
  query: Query | null
}

/**
 * The list on screen: the scope's rows that pass the filter, in sections
 * (by status for one project; by project, in the rail's order, for all).
 * Inside a section the newest comes first.
 */
export function buildList(
  rows: readonly TaskRow[],
  projects: readonly Project[],
  scope: Scope,
  filter: ListFilter
): ListView {
  const { statuses, priorities, query } = filter
  const keys = new Map(projects.map((project) => [project.id, project.key]))
  const scoped = rows.filter((row) => {
    if (!statuses.includes(row.status)) return false
    if (priorities.length > 0 && !priorities.includes(row.priority)) {
      return false
    }
    if (scope.kind === "project" && row.projectId !== scope.projectId) {
      return false
    }
    if (!query) return true
    const key = keys.get(row.projectId)
    const code = key && row.number > 0 ? taskCode(key, row.number) : ""
    return matchesQuery(row.title, code, query)
  })

  const groups: { group: ListGroup; rows: TaskRow[] }[] =
    scope.kind === "all"
      ? projects.map((project) => ({
          group: { type: "project", projectId: project.id },
          rows: scoped.filter((row) => row.projectId === project.id),
        }))
      : STATUS_ORDER.map((status) => ({
          group: { type: "status", status },
          rows: scoped.filter((row) => row.status === status),
        }))

  const items: ListItem[] = []
  const ordered: TaskRow[] = []
  for (const { group, rows: members } of groups) {
    if (members.length === 0) continue
    // Every project's sections by status keep the review-first order.
    const sorted =
      group.type === "project"
        ? sortByStatus(members)
        : members.toSorted(newestFirst)
    items.push({
      kind: "header",
      key: group.type === "status" ? group.status : group.projectId,
      group,
      count: sorted.length,
    })
    for (const row of sorted) {
      items.push({ kind: "row", key: row.id, row })
      ordered.push(row)
    }
  }
  return { items, rows: ordered }
}

/** UUIDv7 ids order by time, so a larger id is newer. */
function newestFirst(a: TaskRow, b: TaskRow) {
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

function statusRank(row: TaskRow) {
  return STATUS_ORDER.indexOf(row.status)
}

function sortByStatus(rows: readonly TaskRow[]) {
  return rows.toSorted(
    (a, b) => statusRank(a) - statusRank(b) || newestFirst(a, b)
  )
}

export type ProjectCount = { open: number; review: number; working: boolean }

/** Per project (and `all`): what is open, what waits on you, who is working. */
export function countByProject(rows: readonly TaskRow[]) {
  const counts = new Map<string, ProjectCount>()
  for (const row of rows) {
    for (const key of [row.projectId, "all"]) {
      const entry = counts.get(key) ?? { open: 0, review: 0, working: false }
      if (row.status !== "done") entry.open += 1
      if (row.status === "review") entry.review += 1
      if (row.working) entry.working = true
      counts.set(key, entry)
    }
  }
  return counts
}

/** Per status, for the chips of the scope on screen. */
export function countByStatus(
  rows: readonly TaskRow[],
  scope: Scope
): Record<TaskStatus, number> {
  const counts: Record<TaskStatus, number> = {
    todo: 0,
    doing: 0,
    review: 0,
    approved: 0,
    done: 0,
  }
  for (const row of rows) {
    if (scope.kind === "project" && row.projectId !== scope.projectId) continue
    counts[row.status] += 1
  }
  return counts
}

/** Per priority, for the menu of the scope on screen. */
export function countByPriority(
  rows: readonly TaskRow[],
  scope: Scope
): Record<TaskPriority, number> {
  const counts: Record<TaskPriority, number> = {
    urgent: 0,
    high: 0,
    medium: 0,
    low: 0,
    none: 0,
  }
  for (const row of rows) {
    if (scope.kind === "project" && row.projectId !== scope.projectId) continue
    counts[row.priority] += 1
  }
  return counts
}
