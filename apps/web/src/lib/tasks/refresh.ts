import type { QueryClient } from "@tanstack/react-query"

import { queryKeys } from "@/lib/query-keys"
import { fetchEvents } from "@/lib/tasks/api"
import {
  mergeEventsHead,
  rowOf,
  upsertRow,
  type EventsData,
} from "@/lib/tasks/cache"
import { taskDetailOptions } from "@/lib/tasks/queries"
import { EVENTS_FIRST_PAGE } from "@/lib/tasks/shared"

/**
 * Reads again the top of a task's history, if it is cached: new entries go on
 * top and the pages already read stay (see `mergeEventsHead`).
 */
export async function refreshEventsHead(
  queryClient: QueryClient,
  workspaceId: string | null,
  taskId: string
) {
  const key = queryKeys.taskEvents(workspaceId, taskId)
  if (!queryClient.getQueryData(key)) return
  try {
    const fresh = await fetchEvents(taskId, undefined, EVENTS_FIRST_PAGE)
    queryClient.setQueryData<EventsData>(key, (data) =>
      mergeEventsHead(data, fresh)
    )
  } catch {
    // Offline for a moment: the next signal or visit reads it.
  }
}

/** One task: its detail, its row in the list and the top of its history. */
async function refreshOne(
  queryClient: QueryClient,
  workspaceId: string,
  taskId: string
) {
  try {
    const detail = await queryClient.fetchQuery({
      ...taskDetailOptions(workspaceId, taskId),
      staleTime: 0,
    })
    upsertRow(queryClient, workspaceId, rowOf(detail))
  } catch {
    // Gone, or no longer visible to me: the list says so.
    await queryClient.invalidateQueries({
      queryKey: queryKeys.taskRows(workspaceId),
      refetchType: "active",
    })
  }
  await refreshEventsHead(queryClient, workspaceId, taskId)
}

/**
 * What a `tasks` signal asks for. It names the tasks that changed: only their
 * detail, their row and the top of their history are read, never the whole
 * list. A signal that names none (or too many) may have changed anything.
 */
export async function refreshTasks(
  queryClient: QueryClient,
  workspaceId: string,
  targets: readonly string[] | null
) {
  if (targets) {
    await Promise.all(
      targets.map((id) => refreshOne(queryClient, workspaceId, id))
    )
    return
  }

  const prefix = queryKeys.tasks(workspaceId)
  await queryClient.invalidateQueries({
    queryKey: prefix,
    refetchType: "active",
    // A history is read from its top, not page by page.
    predicate: (query) => query.queryKey[3] !== "events",
  })
  const ids = queryClient
    .getQueryCache()
    .findAll({ queryKey: [...prefix, "events"] })
    .map((query) => query.queryKey[4])
  await Promise.all(
    ids.flatMap((id) =>
      typeof id === "string"
        ? [refreshEventsHead(queryClient, workspaceId, id)]
        : []
    )
  )
}
