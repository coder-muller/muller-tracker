import type { Query, QueryClient, QueryKey } from "@tanstack/react-query"

import { queryKeys } from "@/lib/query-keys"
import { isRecord } from "@/lib/is-record"
import {
  COALESCE_MS,
  MAX_TARGETS,
  RECONNECT_BASE_MS,
  RECONNECT_MAX_MS,
  USER_TOPICS,
  WORKSPACE_TOPICS,
  type RealtimeChange,
  type UserTopic,
  type WorkspaceTopic,
} from "@/lib/realtime/constants"

/**
 * The query prefixes a workspace topic makes stale. A change that is also a
 * line in the audit log says so with the `audit` topic.
 */
export function keysForWorkspaceTopics(
  workspaceId: string,
  topics: readonly WorkspaceTopic[]
): QueryKey[] {
  const keys: QueryKey[] = []
  for (const topic of topics) {
    if (topic === "workspace") {
      // Name, logo and owner label, and my own rights in it.
      keys.push(queryKeys.current(workspaceId))
    } else if (topic === "members") {
      keys.push(
        queryKeys.members(workspaceId),
        // A change of access moves my own rights, which `current` carries.
        queryKeys.current(workspaceId)
      )
    } else if (topic === "audit") {
      // Every filtered view of the log, under one prefix; `flush` reads only
      // the first page of the ones on screen.
      // The agents of its "who" filter change with it: a first action shows up.
      keys.push(
        queryKeys.auditLogs(workspaceId),
        queryKeys.auditAgents(workspaceId)
      )
    } else if (topic === "projects") {
      keys.push(queryKeys.projects(workspaceId))
    } else if (topic === "tasks") {
      // The list, each detail and each history, under one prefix; `flush`
      // reads only what the signal names (see `refreshTasks`).
      keys.push(queryKeys.tasks(workspaceId))
    } else {
      // The pending invitations come with the members query.
      keys.push(queryKeys.members(workspaceId))
    }
  }
  return keys
}

/**
 * The exact query keys a user topic makes stale (never a whole scope).
 * `session` and `account` also change what the router context holds, which
 * the provider re-reads on its own; `session` lists no query at all because
 * that refresh (`useRefreshWorkspaces`) invalidates what an activation moves.
 * `workspaceId` is the workspace this tab looks at: my name and address show
 * in its members list, and only there.
 */
export function keysForUserTopics(
  topics: readonly UserTopic[],
  workspaceId: string | null = null
): QueryKey[] {
  const keys: QueryKey[] = []
  for (const topic of topics) {
    if (topic === "workspaces") {
      keys.push(queryKeys.myWorkspaces, queryKeys.ownedWorkspaces)
    } else if (topic === "invitations") {
      keys.push(queryKeys.myInvitations)
    } else if (topic === "security") {
      keys.push(queryKeys.sessions, queryKeys.passkeys)
    } else if (topic === "account") {
      // My name and address show in the members of the workspace on screen
      // (other workspaces refetch when opened) and in the delete-account plan.
      if (workspaceId) keys.push(queryKeys.members(workspaceId))
      keys.push(queryKeys.ownedWorkspaces)
    }
  }
  return keys
}

/** Whether a topic needs the session (router context) read again. */
export function needsSessionRefresh(topics: readonly UserTopic[]) {
  return topics.includes("session") || topics.includes("account")
}

/** Everything realtime keeps fresh, as exact keys: the workspace on screen and my lists. */
export function allKeys(workspaceId: string | null): QueryKey[] {
  return [
    ...(workspaceId
      ? [
          queryKeys.current(workspaceId),
          queryKeys.members(workspaceId),
          queryKeys.auditLogs(workspaceId),
          queryKeys.auditAgents(workspaceId),
          queryKeys.projects(workspaceId),
          queryKeys.tasks(workspaceId),
        ]
      : []),
    queryKeys.myWorkspaces,
    queryKeys.myInvitations,
    queryKeys.ownedWorkspaces,
    queryKeys.sessions,
    queryKeys.passkeys,
  ]
}

function isWorkspaceTopic(value: unknown): value is WorkspaceTopic {
  return WORKSPACE_TOPICS.some((topic) => topic === value)
}

function isUserTopic(value: unknown): value is UserTopic {
  return USER_TOPICS.some((topic) => topic === value)
}

/**
 * The ids a frame names, or nothing when it names none or not sanely: a
 * frame that cannot be trusted to say which records changed says any may have.
 */
function parseTargets(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined
  if (value.length > MAX_TARGETS) return undefined
  const ids: string[] = []
  for (const item of value) {
    if (typeof item !== "string" || item === "" || item.length > 100) {
      return undefined
    }
    ids.push(item)
  }
  return ids
}

const EMPTY: RealtimeChange = { room: "workspace", topics: [], origin: null }

/** The `change` frame's data; a malformed one yields no topics. */
export function parseChange(data: string): RealtimeChange {
  try {
    const parsed: unknown = JSON.parse(data)
    if (typeof parsed !== "object" || parsed === null) return EMPTY

    const origin =
      "origin" in parsed && typeof parsed.origin === "string"
        ? parsed.origin
        : null
    const topics: unknown[] =
      "topics" in parsed && Array.isArray(parsed.topics) ? parsed.topics : []

    if ("room" in parsed && parsed.room === "user") {
      return { room: "user", topics: topics.filter(isUserTopic), origin }
    }
    if ("room" in parsed && parsed.room === "workspace") {
      const targets =
        "targets" in parsed ? parseTargets(parsed.targets) : undefined
      return {
        room: "workspace",
        topics: topics.filter(isWorkspaceTopic),
        origin,
        ...(targets ? { targets } : {}),
      }
    }
    return EMPTY
  } catch {
    return EMPTY
  }
}

/** Exponential backoff with full jitter for streams that must be reopened by hand. */
export function reconnectDelay(failures: number, random = Math.random()) {
  const ceiling = Math.min(RECONNECT_BASE_MS * 2 ** failures, RECONNECT_MAX_MS)
  return Math.round(ceiling / 5 + (random * ceiling * 4) / 5)
}

/**
 * A key to invalidate; with `staleBefore`, only queries fetched before it.
 * `targets` are the ids of the records the signals named, or null when any
 * of them did not (anything under the key may have changed).
 */
type Pending = {
  key: QueryKey
  staleBefore: number | null
  targets: ReadonlySet<string> | null
}
type Batch = Map<string, Pending>

const batches = new WeakMap<QueryClient, Batch>()
/** What a hidden tab was told about queries that do not refetch on focus. */
const deferred = new WeakMap<QueryClient, Batch>()

/** Whether a query last fetched at `dataUpdatedAt` predates `staleBefore`. */
export function fetchedBefore(dataUpdatedAt: number, staleBefore: number) {
  return dataUpdatedAt < staleBefore
}

/**
 * Merges a signal for a key into a batch: one without `staleBefore` wins,
 * and so does one without `targets` (the union of the ids otherwise).
 */
function addTo(
  batch: Batch,
  key: QueryKey,
  staleBefore: number | null,
  targets: ReadonlySet<string> | null
) {
  const id = JSON.stringify(key)
  const known = batch.get(id)
  batch.set(id, {
    key,
    staleBefore:
      known === undefined
        ? staleBefore
        : known.staleBefore === null || staleBefore === null
          ? null
          : Math.max(known.staleBefore, staleBefore),
    targets:
      known === undefined
        ? targets
        : known.targets === null || targets === null
          ? null
          : new Set([...known.targets, ...targets]),
  })
}

/** Whether `key` is the prefix of a workspace's audit log views. */
function isAuditLogsKey(
  key: QueryKey
): key is readonly [string, string, ...string[]] {
  return (
    key.length === 4 &&
    key[0] === "workspace" &&
    typeof key[1] === "string" &&
    key[2] === "audit" &&
    key[3] === "log"
  )
}

/** Whether `key` is the prefix of everything a workspace holds about tasks. */
function isTasksKey(
  key: QueryKey
): key is readonly [string, string, ...string[]] {
  return (
    key.length === 3 &&
    key[0] === "workspace" &&
    typeof key[1] === "string" &&
    key[2] === "tasks"
  )
}

/** Whether `key` is a workspace's members query (it carries the invitations). */
function isMembersKey(key: QueryKey) {
  return (
    key.length === 3 &&
    key[0] === "workspace" &&
    typeof key[1] === "string" &&
    key[2] === "members"
  )
}

/** The ids of the rows (`members`, `invitations`) a cached members answer holds. */
function idsHeldBy(data: unknown) {
  const ids = new Set<string>()
  if (!isRecord(data)) return ids
  for (const list of [data.members, data.invitations]) {
    if (!Array.isArray(list)) continue
    for (const row of list) {
      if (isRecord(row) && typeof row.id === "string") ids.add(row.id)
    }
  }
  return ids
}

/**
 * Whether a signal naming `targets` concerns this query. Only the members
 * query is told apart: it holds what the person may see, so a change to a
 * member or invitation it does not hold (one only others may read) changes
 * nothing in it. Everything else, and a signal naming nothing, concerns every
 * query under the key.
 */
function concerns(
  key: QueryKey,
  targets: ReadonlySet<string> | null,
  query: Query
) {
  if (!targets || !isMembersKey(key)) return true
  const held = idsHeldBy(query.state.data)
  return held.size === 0 || [...targets].some((id) => held.has(id))
}

/** Whether the screens showing this query read it again when the tab is focused. */
function refetchesOnFocus(query: Query) {
  return !query.observers.some(
    (observer) => observer.options.refetchOnWindowFocus === false
  )
}

/**
 * The tab was hidden when the signals came: the queries they name that do not
 * read again on focus (lists realtime keeps current) are asked about once it
 * is shown.
 */
function showAgain(queryClient: QueryClient) {
  const waiting = deferred.get(queryClient)
  if (!waiting || waiting.size === 0) return
  deferred.delete(queryClient)
  for (const { key, staleBefore, targets } of waiting.values()) {
    scheduleInvalidation(
      queryClient,
      [key],
      staleBefore,
      targets ? [...targets] : undefined
    )
  }
}

function deferUntilShown(queryClient: QueryClient, pending: Pending) {
  let waiting = deferred.get(queryClient)
  if (!waiting) {
    waiting = new Map()
    deferred.set(queryClient, waiting)
  }
  if (waiting.size === 0) {
    const onChange = () => {
      if (document.hidden) return
      document.removeEventListener("visibilitychange", onChange)
      showAgain(queryClient)
    }
    document.addEventListener("visibilitychange", onChange)
  }
  addTo(waiting, pending.key, pending.staleBefore, pending.targets)
}

function flush(queryClient: QueryClient) {
  const batch = batches.get(queryClient)
  batches.delete(queryClient)
  if (!batch) return

  const hidden = document.hidden
  for (const pending of batch.values()) {
    const { key, staleBefore, targets } = pending
    // A new row in the log only changes its top: read the first page of the
    // views on screen instead of every page of them (after a reconnect too:
    // a gap longer than a page starts the list over from that first page).
    if (isAuditLogsKey(key)) {
      // Loaded on demand: the log's code belongs to the screen, not to
      // every page that listens to realtime.
      const workspaceId = key[1]
      void import("@/lib/audit/head")
        .then(({ refreshAuditHeads }) => {
          refreshAuditHeads(queryClient, workspaceId)
        })
        .catch(() => {
          // The chunk did not load (offline): the next signal or visit reads the top.
        })
      continue
    }

    // A task changed: read the ones the signal names (their detail, their row
    // in the list, the top of their history), not the whole list.
    if (isTasksKey(key)) {
      const workspaceId = key[1]
      // A hidden tab only marks them stale; focus refetches what is on screen.
      if (hidden) {
        void queryClient.invalidateQueries({
          queryKey: key,
          refetchType: "none",
        })
        continue
      }
      void import("@/lib/tasks/refresh")
        .then(({ refreshTasks }) =>
          refreshTasks(queryClient, workspaceId, targets ? [...targets] : null)
        )
        .catch(() => {
          // The chunk did not load (offline): the next signal or visit reads them.
        })
      continue
    }

    const matches = (query: Query) =>
      concerns(key, targets, query) &&
      (staleBefore === null ||
        fetchedBefore(query.state.dataUpdatedAt, staleBefore))

    // A hidden tab only marks queries stale; nothing is fetched for pixels
    // nobody sees. Most refetch on focus, but those that do not (realtime
    // keeps them current) are asked about when the tab is shown.
    if (hidden) {
      void queryClient.invalidateQueries({
        queryKey: key,
        refetchType: "none",
        predicate: matches,
      })
      const stays = queryClient
        .getQueryCache()
        .findAll({ queryKey: key })
        .some((query) => matches(query) && !refetchesOnFocus(query))
      if (stays) deferUntilShown(queryClient, pending)
      continue
    }

    void queryClient.invalidateQueries({
      queryKey: key,
      refetchType: "active",
      predicate: matches,
    })
  }
}

/**
 * Collects signals for COALESCE_MS and invalidates each distinct prefix once.
 * `targets` are the ids of the records the signal touched, when it says.
 * Every write behind a signal has already committed when it arrives, so the
 * round that follows reads it. `staleBefore` (a resync after connecting) skips
 * queries fetched since then: they already read what a signal would announce.
 * A signal for the same key without it wins.
 */
export function scheduleInvalidation(
  queryClient: QueryClient,
  queryKeysToInvalidate: readonly QueryKey[],
  staleBefore: number | null = null,
  targets?: readonly string[]
) {
  let batch = batches.get(queryClient)
  if (!batch) {
    batch = new Map()
    batches.set(queryClient, batch)
    setTimeout(() => flush(queryClient), COALESCE_MS)
  }
  const named = targets ? new Set(targets) : null
  for (const key of queryKeysToInvalidate) addTo(batch, key, staleBefore, named)
}
