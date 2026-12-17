import {
  DEFAULT_STATUSES,
  STATUS_ORDER,
  type Project,
  type TaskRow,
  type TaskStatus,
} from "@/lib/tasks/shared"

/** A project, or every project at once (a view, not a project). */
export type Scope = { kind: "all" } | { kind: "project"; projectId: string }

/**
 * The status chips as the URL holds them: absent is the default; an empty
 * selection ("every chip off", which shows everything) is written `all`.
 */
export function parseStatuses(raw: unknown): TaskStatus[] {
  if (typeof raw !== "string" || raw === "") return [...DEFAULT_STATUSES]
  if (raw === "all") return []
  const wanted = new Set(raw.split(","))
  const statuses = STATUS_ORDER.filter((status) => wanted.has(status))
  return statuses.length > 0 ? statuses : [...DEFAULT_STATUSES]
}

/** The search value for a selection, or undefined for the default. */
export function serializeStatuses(
  statuses: readonly TaskStatus[]
): string | undefined {
  if (isDefaultStatuses(statuses)) return undefined
  if (statuses.length === 0) return "all"
  return STATUS_ORDER.filter((status) => statuses.includes(status)).join(",")
}

export function isDefaultStatuses(statuses: readonly TaskStatus[]) {
  return (
    statuses.length === DEFAULT_STATUSES.length &&
    DEFAULT_STATUSES.every((status) => statuses.includes(status))
  )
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

/**
 * The list on screen: the scope's rows with the chosen statuses, in sections
 * (by status for one project; by project, in the rail's order, for all).
 * Inside a section the newest comes first.
 */
export function buildList(
  rows: readonly TaskRow[],
  projects: readonly Project[],
  scope: Scope,
  statuses: readonly TaskStatus[]
): ListView {
  const shown = statuses.length > 0 ? statuses : STATUS_ORDER
  const scoped = rows.filter(
    (row) =>
      shown.includes(row.status) &&
      (scope.kind === "all" || row.projectId === scope.projectId)
  )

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
