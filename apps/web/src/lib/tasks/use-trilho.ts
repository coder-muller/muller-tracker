import { useCallback, useMemo } from "react"
import { useNavigate, useParams, useSearch } from "@tanstack/react-router"

import { readTrilhoSearch } from "@/lib/tasks/search"
import { useProjects, useTaskRows } from "@/lib/tasks/queries"
import { type Project, type TaskRow } from "@/lib/tasks/shared"
import {
  buildList,
  countByProject,
  countByStatus,
  countByView,
  serializeStatuses,
  viewOf,
  VIEWS,
  type ListView,
  type Scope,
  type ViewKey,
} from "@/lib/tasks/view"

const NO_PROJECTS: Project[] = []
const NO_ROWS: TaskRow[] = []

/**
 * Where the person is in the Trilho, read from the URL: the project (or all of
 * them), the open task and the status chips, joined with the cached lists.
 * Nothing here is state of its own: Back, reload and a shared link all land
 * on the same screen.
 */
export function useTrilho() {
  const params = useParams({ strict: false })
  const search = useSearch({ strict: false })
  const projectsQuery = useProjects()
  const rowsQuery = useTaskRows()

  const projects = projectsQuery.data ?? NO_PROJECTS
  const rows = rowsQuery.data ?? NO_ROWS
  const { statuses, all } = readTrilhoSearch(search)

  const key = typeof params.key === "string" ? params.key.toUpperCase() : null
  const number =
    typeof params.number === "string" ? Number(params.number) : null
  const project = key
    ? (projects.find((item) => item.key === key) ?? null)
    : null

  // The every-project view: no project in the URL, or `all` beside a task.
  const isAll = key === null || all
  const scope: Scope = useMemo(
    () =>
      isAll || !project
        ? { kind: "all" }
        : { kind: "project", projectId: project.id },
    [isAll, project]
  )

  const view: ListView = useMemo(
    () => buildList(rows, projects, scope, statuses),
    [rows, projects, scope, statuses]
  )
  const counts = useMemo(() => countByProject(rows), [rows])
  const statusCounts = useMemo(() => countByStatus(rows, scope), [rows, scope])
  const viewCounts = useMemo(() => countByView(statusCounts), [statusCounts])
  const viewKey = viewOf(statuses)
  // Every task of the scope, whatever the tab: zero means the project (or the
  // workspace) is new, and the tabs have nothing to filter yet.
  const total = viewCounts.all

  const selected = useMemo(() => {
    if (!project || number === null || !Number.isInteger(number)) return null
    return (
      rows.find(
        (row) => row.projectId === project.id && row.number === number
      ) ?? null
    )
  }, [rows, project, number])

  const projectOf = useCallback(
    (id: string) => projects.find((item) => item.id === id),
    [projects]
  )

  return {
    projects,
    rows,
    /** Both lists have answered (the project in the URL can be told from a typo). */
    ready: projectsQuery.isSuccess && rowsQuery.isSuccess,
    failed: projectsQuery.isError || rowsQuery.isError,
    refetch: () => {
      void projectsQuery.refetch()
      void rowsQuery.refetch()
    },
    key,
    number,
    project,
    isAll,
    /** `all` is in the URL: the every-project list shows beside a task. */
    allFlag: all,
    scope,
    statuses,
    view,
    counts,
    statusCounts,
    viewCounts,
    /** The tab on screen; null for an old link with some other mix. */
    viewKey,
    total,
    /** The tabs only appear once there is something to tell apart. */
    hasTabs:
      projectsQuery.isSuccess &&
      rowsQuery.isSuccess &&
      projects.length > 0 &&
      (key === null || project !== null) &&
      total > 0,
    selected,
    projectOf,
  }
}

export type Trilho = ReturnType<typeof useTrilho>

/** Every move inside the Trilho, keeping the chips (and the all-view) in the URL. */
export function useTrilhoNav(trilho: Pick<Trilho, "isAll" | "statuses">) {
  const navigate = useNavigate()
  const { isAll, statuses } = trilho
  const status = serializeStatuses(statuses)

  /** `onPhone`: `/projects` alone is the list of projects there, so it says `all`. */
  const openAll = useCallback(
    (onPhone = false) =>
      navigate({
        to: "/projects",
        search: { status, all: onPhone ? (true as const) : undefined },
      }),
    [navigate, status]
  )

  const openProject = useCallback(
    (key: string) =>
      navigate({
        to: "/projects/$key",
        params: { key },
        search: { status },
      }),
    [navigate, status]
  )

  const openTask = useCallback(
    (project: Project, row: TaskRow, replace = false) =>
      navigate({
        to: "/projects/$key/$number",
        params: { key: project.key, number: String(row.number) },
        search: { status, all: isAll ? (true as const) : undefined },
        replace,
      }),
    [navigate, status, isAll]
  )

  /** Back from the task to its list. */
  const closeTask = useCallback(
    (key: string | null) =>
      key && !isAll
        ? navigate({
            to: "/projects/$key",
            params: { key },
            search: { status },
            replace: true,
          })
        : navigate({
            to: "/projects",
            search: { status, all: isAll ? (true as const) : undefined },
            replace: true,
          }),
    [navigate, status, isAll]
  )

  /** Switch tabs: the view is the `status` of the URL, so it survives reload and sharing. */
  const setView = useCallback(
    (next: ViewKey) => {
      const value = serializeStatuses(
        VIEWS.find((view) => view.key === next)?.statuses ?? []
      )
      return navigate({
        to: ".",
        search: (previous: Record<string, unknown>) => ({
          ...previous,
          status: value,
        }),
        replace: true,
      })
    },
    [navigate]
  )

  return { openAll, openProject, openTask, closeTask, setView }
}
