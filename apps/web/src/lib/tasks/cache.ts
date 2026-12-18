import type { InfiniteData, QueryClient } from "@tanstack/react-query"

import { queryKeys } from "@/lib/query-keys"
import type {
  TaskDetail,
  TaskEvent,
  TaskEventsPage,
  TaskRow,
} from "@/lib/tasks/shared"

/**
 * Edits to what the screens cached, for optimistic updates and for the
 * realtime refresh. Rows live in one list (every project); a task's detail
 * and history each have a query of their own.
 */

export type EventsData = InfiniteData<TaskEventsPage, string | undefined>

/** The compact row a detail carries. */
export function rowOf(detail: TaskDetail): TaskRow {
  return {
    id: detail.id,
    projectId: detail.projectId,
    number: detail.number,
    title: detail.title,
    status: detail.status,
    priority: detail.priority,
    imageCount: detail.imageCount,
    prUrl: detail.prUrl,
    working: detail.working,
    claimedByName: detail.claimedByName,
    claimedByAvatar: detail.claimedByAvatar,
    claimedAt: detail.claimedAt,
    lastSignalAt: detail.lastSignalAt,
    updatedAt: detail.updatedAt,
  }
}

/** A row that exists in the list gets the new fields; a new one is added. */
export function upsertRow(
  queryClient: QueryClient,
  workspaceId: string | null,
  row: TaskRow
) {
  queryClient.setQueryData<TaskRow[]>(
    queryKeys.taskRows(workspaceId),
    (rows) => {
      if (!rows) return rows
      return rows.some((item) => item.id === row.id)
        ? rows.map((item) => (item.id === row.id ? row : item))
        : [row, ...rows]
    }
  )
}

export function removeRow(
  queryClient: QueryClient,
  workspaceId: string | null,
  id: string
) {
  queryClient.setQueryData<TaskRow[]>(queryKeys.taskRows(workspaceId), (rows) =>
    rows?.filter((item) => item.id !== id)
  )
}

/** What a rollback needs to put one task back as it was. */
export type TaskSnapshot = {
  row: TaskRow | undefined
  detail: TaskDetail | undefined
}

export function snapshotTask(
  queryClient: QueryClient,
  workspaceId: string | null,
  id: string
): TaskSnapshot {
  return {
    row: queryClient
      .getQueryData<TaskRow[]>(queryKeys.taskRows(workspaceId))
      ?.find((item) => item.id === id),
    detail: queryClient.getQueryData<TaskDetail>(
      queryKeys.taskDetail(workspaceId, id)
    ),
  }
}

/** Shows a change at once, in the list and in the detail. */
export function patchTaskNow(
  queryClient: QueryClient,
  workspaceId: string | null,
  id: string,
  patch: Partial<TaskDetail>
) {
  const stamp = { ...patch, updatedAt: new Date().toISOString() }
  queryClient.setQueryData<TaskRow[]>(queryKeys.taskRows(workspaceId), (rows) =>
    rows?.map((row) => (row.id === id ? { ...row, ...pickRow(stamp) } : row))
  )
  queryClient.setQueryData<TaskDetail>(
    queryKeys.taskDetail(workspaceId, id),
    (detail) => (detail ? { ...detail, ...stamp } : detail)
  )
}

function pickRow(patch: Partial<TaskDetail>): Partial<TaskRow> {
  const row: Partial<TaskRow> = {}
  if (patch.title !== undefined) row.title = patch.title
  if (patch.status !== undefined) row.status = patch.status
  if (patch.priority !== undefined) row.priority = patch.priority
  if (patch.prUrl !== undefined) row.prUrl = patch.prUrl
  if (patch.working !== undefined) row.working = patch.working
  if (patch.claimedByName !== undefined) row.claimedByName = patch.claimedByName
  if (patch.claimedByAvatar !== undefined)
    row.claimedByAvatar = patch.claimedByAvatar
  if (patch.imageCount !== undefined) row.imageCount = patch.imageCount
  if (patch.updatedAt !== undefined) row.updatedAt = patch.updatedAt
  return row
}

export function restoreTask(
  queryClient: QueryClient,
  workspaceId: string | null,
  id: string,
  snapshot: TaskSnapshot
) {
  const { row, detail } = snapshot
  if (row) upsertRow(queryClient, workspaceId, row)
  if (detail) {
    queryClient.setQueryData(queryKeys.taskDetail(workspaceId, id), detail)
  }
}

/** Takes in what the server answered: the detail, the row and nothing else. */
export function settleTask(
  queryClient: QueryClient,
  workspaceId: string | null,
  detail: TaskDetail
) {
  queryClient.setQueryData(queryKeys.taskDetail(workspaceId, detail.id), detail)
  upsertRow(queryClient, workspaceId, rowOf(detail))
}

/** Puts a just-written entry at the top of the open history, if there is one. */
export function prependEvent(
  queryClient: QueryClient,
  workspaceId: string | null,
  taskId: string,
  event: TaskEvent
) {
  queryClient.setQueryData<EventsData>(
    queryKeys.taskEvents(workspaceId, taskId),
    (data) => {
      const first = data?.pages[0]
      if (!data || !first) return data
      return {
        ...data,
        pages: [
          { ...first, items: [event, ...first.items] },
          ...data.pages.slice(1),
        ],
      }
    }
  )
}

export function dropEvent(
  queryClient: QueryClient,
  workspaceId: string | null,
  taskId: string,
  eventId: string
) {
  queryClient.setQueryData<EventsData>(
    queryKeys.taskEvents(workspaceId, taskId),
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          items: page.items.filter((item) => item.id !== eventId),
          nextCursor: page.nextCursor,
        })),
      }
  )
}

/**
 * The history after a fresh first page arrived: the new entries go on top and
 * the pages already read stay. Optimistic entries (`tmp-`) give way to the
 * real ones. If more arrived than a page holds there is a gap between the new
 * top and what was read, so the list starts over from the fresh page.
 */
export function mergeEventsHead(
  data: EventsData | undefined,
  fresh: TaskEventsPage
): EventsData {
  const params: (string | undefined)[] = [undefined]
  if (!data || data.pages.length === 0) {
    return { pages: [fresh], pageParams: params }
  }

  const seen = new Set(fresh.items.map((item) => item.id))
  const oldest = fresh.items.at(-1)
  const previousTop = data.pages[0]?.items.find(
    (item) => !item.id.startsWith("tmp-")
  )
  const gap =
    oldest !== undefined &&
    fresh.nextCursor !== null &&
    previousTop !== undefined &&
    previousTop.id < oldest.id
  if (gap) return { pages: [fresh], pageParams: params }

  // The first page held entries older than the fresh one reaches: they stay,
  // and the cursor is the one that follows them.
  const first = data.pages[0]
  const kept =
    first && oldest
      ? first.items.filter(
          (item) => !item.id.startsWith("tmp-") && item.id < oldest.id
        )
      : []
  const head: TaskEventsPage =
    kept.length > 0 && first
      ? { items: [...fresh.items, ...kept], nextCursor: first.nextCursor }
      : fresh
  const older = data.pages.slice(1).map((page) => ({
    items: page.items.filter((item) => !seen.has(item.id)),
    nextCursor: page.nextCursor,
  }))
  return {
    pages: [head, ...older],
    pageParams: [undefined, ...data.pageParams.slice(1)],
  }
}
