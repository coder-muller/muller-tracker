import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useQuery,
  type QueryClient,
} from "@tanstack/react-query"

import {
  fetchEvents,
  fetchProjects,
  fetchTask,
  fetchTaskRows,
} from "@/lib/tasks/api"
import {
  EVENTS_FIRST_PAGE,
  EVENTS_NEXT_PAGE,
  type TaskEventsPage,
} from "@/lib/tasks/shared"
import { queryKeys } from "@/lib/query-keys"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

/** A prefetch on hover is skipped while what is cached is this fresh. */
const PREFETCH_FRESH_MS = 30_000

function projectsOptions(workspaceId: string | null) {
  return queryOptions({
    queryKey: queryKeys.projects(workspaceId),
    queryFn: fetchProjects,
    enabled: workspaceId !== null,
  })
}

function taskRowsOptions(workspaceId: string | null) {
  return queryOptions({
    queryKey: queryKeys.taskRows(workspaceId),
    queryFn: fetchTaskRows,
    enabled: workspaceId !== null,
  })
}

export function taskDetailOptions(workspaceId: string | null, taskId: string) {
  return queryOptions({
    queryKey: queryKeys.taskDetail(workspaceId, taskId),
    queryFn: () => fetchTask(taskId),
  })
}

function taskEventsOptions(workspaceId: string | null, taskId: string) {
  return infiniteQueryOptions({
    queryKey: queryKeys.taskEvents(workspaceId, taskId),
    queryFn: ({ pageParam }): Promise<TaskEventsPage> =>
      fetchEvents(
        taskId,
        pageParam,
        pageParam ? EVENTS_NEXT_PAGE : EVENTS_FIRST_PAGE
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
}

export function useProjects() {
  return useQuery(projectsOptions(useActiveWorkspaceId()))
}

export function useTaskRows() {
  return useQuery(taskRowsOptions(useActiveWorkspaceId()))
}

export function useTaskDetail(taskId: string | null) {
  const workspaceId = useActiveWorkspaceId()
  return useQuery({
    ...taskDetailOptions(workspaceId, taskId ?? ""),
    enabled: taskId !== null && workspaceId !== null,
  })
}

export function useTaskEvents(taskId: string | null, enabled: boolean) {
  const workspaceId = useActiveWorkspaceId()
  return useInfiniteQuery({
    ...taskEventsOptions(workspaceId, taskId ?? ""),
    enabled: enabled && taskId !== null && workspaceId !== null,
  })
}

/**
 * Warms what opening a task reads: its detail and the first page of its
 * history. Called on hover, focus and J/K; a fresh cache makes it free.
 */
export function prefetchTask(
  queryClient: QueryClient,
  workspaceId: string | null,
  taskId: string
) {
  if (workspaceId === null || taskId.startsWith("tmp-")) return
  void queryClient.prefetchQuery({
    ...taskDetailOptions(workspaceId, taskId),
    staleTime: PREFETCH_FRESH_MS,
  })
  void queryClient.prefetchInfiniteQuery({
    ...taskEventsOptions(workspaceId, taskId),
    pages: 1,
    staleTime: PREFETCH_FRESH_MS,
  })
}
