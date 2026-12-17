import type { QueryClient, QueryKey } from "@tanstack/react-query"

import { queryKeys } from "@/lib/query-keys"
import {
  COALESCE_MS,
  RECONNECT_BASE_MS,
  RECONNECT_MAX_MS,
  USER_TOPICS,
  WORKSPACE_TOPICS,
  type RealtimeChange,
  type UserTopic,
  type WorkspaceTopic,
} from "@/lib/realtime/constants"

/**
 * The query prefixes a workspace topic makes stale. Every change is also a
 * line in the audit log, so each topic refreshes it.
 */
export function keysForWorkspaceTopics(
  workspaceId: string,
  topics: readonly WorkspaceTopic[]
): QueryKey[] {
  const keys: QueryKey[] = []
  for (const topic of topics) {
    if (topic === "workspace") {
      // Name, logo and owner label, and my own rights in it.
      keys.push(queryKeys.current(workspaceId), queryKeys.audit(workspaceId))
    } else if (topic === "members") {
      keys.push(
        queryKeys.members(workspaceId),
        // A change of access moves my own rights, which `current` carries.
        queryKeys.current(workspaceId),
        queryKeys.audit(workspaceId)
      )
    } else {
      // The pending invitations come with the members query.
      keys.push(queryKeys.members(workspaceId), queryKeys.audit(workspaceId))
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
          queryKeys.audit(workspaceId),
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
      return {
        room: "workspace",
        topics: topics.filter(isWorkspaceTopic),
        origin,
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

/** A key to invalidate; with `staleBefore`, only queries fetched before it. */
type Pending = { key: QueryKey; staleBefore: number | null }
type Batch = Map<string, Pending>

const batches = new WeakMap<QueryClient, Batch>()

/** Whether a query last fetched at `dataUpdatedAt` predates `staleBefore`. */
export function fetchedBefore(dataUpdatedAt: number, staleBefore: number) {
  return dataUpdatedAt < staleBefore
}

function flush(queryClient: QueryClient) {
  const batch = batches.get(queryClient)
  batches.delete(queryClient)
  if (!batch) return

  // A hidden tab only marks queries stale; they refetch when it is shown
  // again, so nothing is fetched for pixels nobody sees.
  const refetchType = document.hidden ? "none" : "active"
  for (const { key, staleBefore } of batch.values()) {
    void queryClient.invalidateQueries({
      queryKey: key,
      refetchType,
      ...(staleBefore === null
        ? {}
        : {
            predicate: (query) =>
              fetchedBefore(query.state.dataUpdatedAt, staleBefore),
          }),
    })
  }
}

/**
 * Collects signals for COALESCE_MS and invalidates each distinct prefix once.
 * Every write behind a signal has already committed when it arrives, so the
 * round that follows reads it. `staleBefore` (a resync after connecting) skips
 * queries fetched since then: they already read what a signal would announce.
 * A signal for the same key without it wins.
 */
export function scheduleInvalidation(
  queryClient: QueryClient,
  queryKeysToInvalidate: readonly QueryKey[],
  staleBefore: number | null = null
) {
  let batch = batches.get(queryClient)
  if (!batch) {
    batch = new Map()
    batches.set(queryClient, batch)
    setTimeout(() => flush(queryClient), COALESCE_MS)
  }
  for (const key of queryKeysToInvalidate) {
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
    })
  }
}
