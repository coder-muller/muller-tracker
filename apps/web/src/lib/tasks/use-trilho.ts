import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useNavigate, useParams, useSearch } from "@tanstack/react-router"

import { compileQuery } from "@/lib/tasks/query"
import { readTrilhoSearch, serializeQuery } from "@/lib/tasks/search"
import { useProjects, useTaskRows } from "@/lib/tasks/queries"
import {
  type Project,
  type TaskPriority,
  type TaskRow,
  type TaskStatus,
} from "@/lib/tasks/shared"
import {
  buildList,
  countByPriority,
  countByProject,
  countByStatus,
  serializePriorities,
  serializeStatuses,
  type ListView,
  type Scope,
} from "@/lib/tasks/view"

/** How long typing rests before the URL follows; the list never waits. */
const QUERY_URL_DELAY = 300

const NO_PROJECTS: Project[] = []
const NO_ROWS: TaskRow[] = []

/**
 * The typed search. The list follows every keystroke, the URL (`?q=`) only
 * once typing rests, and Back or a link written by someone else brings the
 * text in. `flush` writes at once (clearing the box is not typing).
 */
function useQuery(urlQuery: string) {
  const navigate = useNavigate()
  const [query, setQuery] = useState(urlQuery)
  // The last text this hook wrote to the URL: its echo is not news.
  const written = useRef(urlQuery)

  const write = useCallback(
    (value: string) => {
      written.current = value
      void navigate({
        to: ".",
        search: (previous: Record<string, unknown>) => ({
          ...previous,
          q: serializeQuery(value),
        }),
        replace: true,
      })
    },
    [navigate]
  )

  // A different search in the URL than the one written: Back, or a new link.
  useEffect(() => {
    if (urlQuery === written.current) return
    written.current = urlQuery
    setQuery(urlQuery)
  }, [urlQuery])

  useEffect(() => {
    if (query === written.current) return undefined
    const id = window.setTimeout(() => write(query), QUERY_URL_DELAY)
    return () => window.clearTimeout(id)
  }, [query, write])

  const change = useCallback(
    (value: string, flush = false) => {
      setQuery(value)
      if (flush) write(value)
    },
    [write]
  )

  return [query, change] as const
}

/**
 * Where the person is in the Trilho, read from the URL: the project (or all of
 * them), the open task and the filters, joined with the cached lists. Only the
 * text being typed is state of its own, and it is back in the URL a moment
 * later: Back, reload and a shared link all land on the same screen.
 */
export function useTrilho() {
  const params = useParams({ strict: false })
  const search = useSearch({ strict: false })
  const projectsQuery = useProjects()
  const rowsQuery = useTaskRows()

  const projects = projectsQuery.data ?? NO_PROJECTS
  const rows = rowsQuery.data ?? NO_ROWS
  const {
    statuses,
    priorities,
    query: urlQuery,
    all,
  } = readTrilhoSearch(search)
  const [query, setQuery] = useQuery(urlQuery)
  // Typing stays instant; the list catches up when the thread is free.
  const listQuery = useDeferredValue(query)
  const compiled = useMemo(() => compileQuery(listQuery), [listQuery])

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
    () =>
      buildList(rows, projects, scope, {
        statuses,
        priorities,
        query: compiled,
      }),
    [rows, projects, scope, statuses, priorities, compiled]
  )
  const counts = useMemo(() => countByProject(rows), [rows])
  const statusCounts = useMemo(() => countByStatus(rows, scope), [rows, scope])
  const priorityCounts = useMemo(
    () => countByPriority(rows, scope),
    [rows, scope]
  )
  // Every task of the scope, whatever the filters: zero means the project (or
  // the workspace) is new, and the bar has nothing to narrow down yet.
  const total = useMemo(
    () => Object.values(statusCounts).reduce((sum, count) => sum + count, 0),
    [statusCounts]
  )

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
    priorities,
    /** What is typed in the search box, as it is typed. */
    query,
    setQuery,
    /** What the list is filtered by right now (it may trail `query` a beat). */
    listQuery,
    view,
    counts,
    statusCounts,
    priorityCounts,
    total,
    /** The search and filters only appear once there is something to narrow down. */
    hasBar:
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

/** Every move inside the Trilho, keeping the filters (and the all-view) in the URL. */
export function useTrilhoNav(
  trilho: Pick<Trilho, "isAll" | "statuses" | "priorities" | "query">
) {
  const navigate = useNavigate()
  const { isAll, statuses, priorities, query } = trilho
  const status = serializeStatuses(statuses)
  const prio = serializePriorities(priorities)
  const q = serializeQuery(query)

  /** `onPhone`: `/projects` alone is the list of projects there, so it says `all`. */
  const openAll = useCallback(
    (onPhone = false) =>
      navigate({
        to: "/projects",
        search: { status, prio, q, all: onPhone ? (true as const) : undefined },
      }),
    [navigate, status, prio, q]
  )

  const openProject = useCallback(
    (key: string) =>
      navigate({
        to: "/projects/$key",
        params: { key },
        search: { status, prio, q },
      }),
    [navigate, status, prio, q]
  )

  const openTask = useCallback(
    (project: Project, row: TaskRow, replace = false) =>
      navigate({
        to: "/projects/$key/$number",
        params: { key: project.key, number: String(row.number) },
        search: { status, prio, q, all: isAll ? (true as const) : undefined },
        replace,
      }),
    [navigate, status, prio, q, isAll]
  )

  /** Back from the task to its list. */
  const closeTask = useCallback(
    (key: string | null) =>
      key && !isAll
        ? navigate({
            to: "/projects/$key",
            params: { key },
            search: { status, prio, q },
            replace: true,
          })
        : navigate({
            to: "/projects",
            search: {
              status,
              prio,
              q,
              all: isAll ? (true as const) : undefined,
            },
            replace: true,
          }),
    [navigate, status, prio, q, isAll]
  )

  /** Marks the filters in the URL: the list keeps them through reload and sharing. */
  const setFilters = useCallback(
    (next: {
      statuses: readonly TaskStatus[]
      priorities: readonly TaskPriority[]
    }) =>
      navigate({
        to: ".",
        search: (previous: Record<string, unknown>) => ({
          ...previous,
          status: serializeStatuses(next.statuses),
          prio: serializePriorities(next.priorities),
        }),
        replace: true,
      }),
    [navigate]
  )

  return { openAll, openProject, openTask, closeTask, setFilters }
}
