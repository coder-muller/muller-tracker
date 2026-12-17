import {
  hashKey,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query"
import type { AuditPage, WireAuditEntry } from "api/audit-shared"

import { fetchAuditPage } from "@/lib/audit/fetch"
import { parseAuditSearch, type AuditSearch } from "@/lib/audit/search"
import { isRecord } from "@/lib/is-record"
import { queryKeys } from "@/lib/query-keys"

type AuditData = InfiniteData<AuditPage, string | null>

/** Newest first: the order the log is read in (`created_at`, then `id`). */
function newer(a: WireAuditEntry, b: WireAuditEntry) {
  if (a.at !== b.at) return a.at > b.at
  return a.id > b.id
}

/**
 * Puts the log's newest page above the pages already loaded, without touching
 * them. The pages hang on each other's cursors, and an arrival moves nothing
 * below the top: reading every page again would shift every cursor and cost a
 * request per page for rows that did not change.
 *
 * `fresh` is the log's first page as it is now. Every row of it that is not
 * known yet and is newer than the oldest row we hold is an arrival: it goes
 * into the first page at its place, wherever it falls. That is not only "the
 * rows above the newest we had": a row whose transaction committed late can
 * land BELOW a row an earlier read already saw. Rows in both get the fresh
 * copy, which is how a renamed person reads. When `fresh` is full of rows
 * newer than anything we hold (a burst longer than a page) nothing links the
 * two, so the list starts over from `fresh`.
 */
export function mergeAuditHead(
  old: AuditData | undefined,
  fresh: AuditPage,
  whenHeadDropped: "keep" | "restart" = "keep"
): AuditData | undefined {
  if (old === undefined) return undefined

  // `maxPages` drops the first page once the list is long: the top is no
  // longer loaded, so there is nothing to put arrivals above. A signal leaves
  // the reader where they are; a visit starts over from the top.
  if (old.pageParams[0] !== null) {
    return whenHeadDropped === "restart"
      ? { pages: [fresh], pageParams: [null] }
      : old
  }

  const [first, ...rest] = old.pages
  const newest = first?.entries[0]
  if (!first || !newest) {
    // Nothing was there: the fresh page is the whole list.
    return { pages: [fresh, ...rest], pageParams: old.pageParams }
  }

  const known = new Set<string>()
  for (const page of old.pages) {
    for (const entry of page.entries) known.add(entry.id)
  }
  const oldest = old.pages.at(-1)?.entries.at(-1) ?? newest

  const reaches = fresh.entries.some(
    (entry) => known.has(entry.id) || !newer(entry, newest)
  )
  if (!reaches && fresh.nextCursor !== null) {
    return { pages: [fresh], pageParams: [null] }
  }

  const byId = new Map(fresh.entries.map((entry) => [entry.id, entry]))
  const arrivals = fresh.entries.filter(
    (entry) => !known.has(entry.id) && newer(entry, oldest)
  )
  if (arrivals.length === 0 && !first.entries.some((e) => byId.has(e.id))) {
    return old
  }

  const entries = [
    ...arrivals,
    ...first.entries.map((entry) => byId.get(entry.id) ?? entry),
  ]
  if (arrivals.some((e) => !newer(e, newest))) {
    entries.sort((a, b) => (a.id === b.id ? 0 : newer(a, b) ? -1 : 1))
  }
  return {
    pages: [
      // Still the position after the last row of this page.
      { entries, nextCursor: first.nextCursor },
      ...rest,
    ],
    pageParams: old.pageParams,
  }
}

/** Resolves once nothing is being fetched for `key` (a "load more" in flight). */
function untilIdle(queryClient: QueryClient, key: QueryKey) {
  const cache = queryClient.getQueryCache()
  const busy = () =>
    cache.find({ queryKey: key, exact: true })?.state.fetchStatus === "fetching"
  if (!busy()) return Promise.resolve()

  return new Promise<void>((resolve) => {
    const stop = cache.subscribe(() => {
      if (busy()) return
      stop()
      resolve()
    })
  })
}

type Running = { again: boolean }
const running = new WeakMap<QueryClient, Map<string, Running>>()

/**
 * Reads the first page of one filtered view and merges it in. One at a time
 * per view: a signal that lands meanwhile asks for one more round after it.
 * The merge waits for a "load more" in flight, which would otherwise answer
 * with the pages it started from and drop the rows just put on top. A failed
 * read is left to the next signal or visit.
 */
async function refreshHead(
  queryClient: QueryClient,
  workspaceId: string,
  filters: AuditSearch,
  whenHeadDropped: "keep" | "restart"
) {
  const key = queryKeys.auditLog(workspaceId, filters)
  const hash = hashKey(key)
  let table = running.get(queryClient)
  if (!table) {
    table = new Map()
    running.set(queryClient, table)
  }
  const current = table.get(hash)
  if (current) {
    current.again = true
    return
  }

  const state: Running = { again: false }
  table.set(hash, state)
  try {
    do {
      state.again = false
      // Not loaded yet: its first fetch reads the top anyway.
      if (queryClient.getQueryData(key) === undefined) return
      // oxlint-disable-next-line eslint/no-await-in-loop -- one round at a time on purpose
      const fresh = await fetchAuditPage(workspaceId, filters, null)
      // oxlint-disable-next-line eslint/no-await-in-loop -- see above
      await untilIdle(queryClient, key)
      queryClient.setQueryData<AuditData>(key, (old) =>
        mergeAuditHead(old, fresh, whenHeadDropped)
      )
    } while (state.again)
  } catch {
    // Offline or refused: the next signal, or the next visit, tries again.
  } finally {
    table.delete(hash)
  }
}

/** A list kept from an earlier visit: it may have missed rows since. */
export function catchUpAuditHead(
  queryClient: QueryClient,
  workspaceId: string,
  filters: AuditSearch
) {
  return refreshHead(queryClient, workspaceId, filters, "restart")
}

/** The filters a cached view was keyed with (`queryKeys.auditLog`). */
function filtersOf(key: QueryKey): AuditSearch | null {
  const filters = key[4]
  return isRecord(filters) ? parseAuditSearch(filters) : null
}

const waiting = new WeakMap<QueryClient, Set<string>>()

/**
 * A new row in a workspace's log: every view of it that is on screen reads its
 * first page. Views nobody looks at wait for their next visit
 * (`catchUpAuditHead`), and a hidden tab waits until it is shown.
 */
export function refreshAuditHeads(
  queryClient: QueryClient,
  workspaceId: string
) {
  if (document.hidden) {
    let workspaces = waiting.get(queryClient)
    if (!workspaces) {
      workspaces = new Set()
      waiting.set(queryClient, workspaces)
    }
    if (workspaces.size === 0) {
      document.addEventListener(
        "visibilitychange",
        () => {
          const pending = [...(waiting.get(queryClient) ?? [])]
          waiting.get(queryClient)?.clear()
          for (const id of pending) refreshAuditHeads(queryClient, id)
        },
        { once: true }
      )
    }
    workspaces.add(workspaceId)
    return
  }

  const views = queryClient
    .getQueryCache()
    .findAll({ queryKey: queryKeys.auditLogs(workspaceId), type: "active" })
  for (const view of views) {
    const filters = filtersOf(view.queryKey)
    if (filters) void refreshHead(queryClient, workspaceId, filters, "keep")
  }
}
