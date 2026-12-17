import { useCallback, useEffect, useRef, type ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"

import { invalidateSession } from "@/lib/auth/session"
import { useRefreshWorkspaces } from "@/lib/workspaces/refresh"
import { notifyWorkspaceChanged } from "@/lib/workspaces/workspace-header"
import { queryKeys } from "@/lib/query-keys"
import { COALESCE_MS, WATCHDOG_TICK_MS } from "@/lib/realtime/constants"
import { pollDelay } from "@/lib/realtime/poll-backoff"
import {
  allKeys,
  keysForWorkspaceTopics,
  keysForUserTopics,
  needsSessionRefresh,
  parseChange,
  reconnectDelay,
  scheduleInvalidation,
} from "@/lib/realtime/invalidation"
import {
  isStreamStale,
  shouldReconnectOnVisible,
} from "@/lib/realtime/liveness"
import { realtimeOrigin } from "@/lib/realtime/origin"

const FRAMES = [
  "ready",
  "change",
  "resync",
  "revoked",
  "ping",
  "max-age",
] as const

/** What a refused open answers when the tab's workspace is not the session's. */
const WORKSPACE_REFUSED = new Set([400, 409])
/** The session itself is gone (signed out elsewhere, suspended). */
const SESSION_GONE = 401

/**
 * EventSource hides the HTTP status of a refused open (401/409/503). Ask the
 * same URL once with fetch, read the status from the headers and abort before
 * any body streams. Null when the probe itself failed (network down).
 */
async function probeStatus(url: string, signal: AbortSignal) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener("abort", abort)
  try {
    const response = await fetch(url, {
      cache: "no-store",
      credentials: "same-origin",
      headers: { accept: "text/event-stream" },
      signal: controller.signal,
    })
    controller.abort()
    return response.status
  } catch {
    return null
  } finally {
    signal.removeEventListener("abort", abort)
  }
}

type SessionRefresh = "workspaces" | "user"

/**
 * Reads the session again where the screens take it from the router context
 * (my name, my active workspace), once per burst of signals. A hidden tab waits
 * until it is shown: nobody sees the difference before that. `workspaces` is
 * the whole workspaces refresh (it re-runs the route guards) and includes
 * `user`, which only forgets the cached session and re-runs the loaders.
 */
function useSessionRefresh() {
  const router = useRouter()
  const refreshWorkspaces = useRefreshWorkspaces()
  const latest = useRef({ router, refreshWorkspaces })
  const pending = useRef<SessionRefresh | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    latest.current = { router, refreshWorkspaces }
  })

  const run = useCallback(() => {
    timer.current = null
    const kind = pending.current
    if (!kind || document.hidden) return
    pending.current = null
    if (kind === "workspaces") {
      void latest.current.refreshWorkspaces()
    } else {
      invalidateSession()
      void latest.current.router.invalidate()
    }
  }, [])

  const schedule = useCallback(
    (kind: SessionRefresh) => {
      if (pending.current !== "workspaces") pending.current = kind
      timer.current ??= setTimeout(run, COALESCE_MS)
    },
    [run]
  )

  useEffect(() => {
    function onVisible() {
      if (!document.hidden && pending.current) {
        timer.current ??= setTimeout(run, COALESCE_MS)
      }
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      document.removeEventListener("visibilitychange", onVisible)
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
    }
  }, [run])

  return schedule
}

/**
 * One EventSource per tab: my own user room (inbox, workspaces, account) and,
 * when a workspace is active, that workspace's room. The server only says that
 * something changed; the data is refetched through the normal, access-checked
 * queries. Mount it in the signed-in layout; with no session there is no
 * stream.
 */
export function RealtimeProvider({
  workspaceId,
  children,
}: {
  workspaceId: string | null
  children: ReactNode
}) {
  const queryClient = useQueryClient()
  const schedule = useSessionRefresh()

  useEffect(() => {
    const workspace = workspaceId
    const url = workspace
      ? `/api/realtime?workspace=${encodeURIComponent(workspace)}`
      : "/api/realtime"

    let source: EventSource | null = null
    let disposed = false
    // Signals may have been missed (or queries fetched before the stream was
    // up): the next `ready` refetches everything realtime keeps fresh. The
    // first connect starts out needing it when any such query is cached.
    let needsFullResync = hasManagedData()
    // The server closed at max-age on purpose: only the lists can have moved
    // in the few seconds between close and reopen.
    let needsLightResync = false
    let expectedClose = false
    let failures = 0
    // The refusal probe runs once per outage; a `ready` re-arms it.
    let probed = false
    let lastEventAt = Date.now()
    let hiddenAt: number | null = document.hidden ? Date.now() : null
    let poll: ReturnType<typeof setTimeout> | null = null
    let reopen: ReturnType<typeof setTimeout> | null = null
    const probes = new AbortController()

    function hasManagedData() {
      return queryClient
        .getQueryCache()
        .getAll()
        .some(
          (query) =>
            query.state.dataUpdatedAt > 0 &&
            allKeys(workspace).some((key) =>
              key.every((part, index) => query.queryKey[index] === part)
            )
        )
    }

    /** What changes without a workspace being involved, and the workspace's lists. */
    function listKeys() {
      return [
        ...(workspace
          ? keysForWorkspaceTopics(workspace, [
              "workspace",
              "members",
              "audit",
              "projects",
              "tasks",
            ])
          : []),
        ...keysForUserTopics(["workspaces", "invitations"]),
      ]
    }

    // The first poll comes after POLL_MS, so a brief outage behaves as
    // before; a long one backs off (30s, 60s, 120s, ...) to spare the API.
    function startPolling() {
      if (poll) return
      let polls = 0
      const tick = () => {
        scheduleInvalidation(queryClient, listKeys())
        polls += 1
        poll = setTimeout(tick, pollDelay(polls))
      }
      poll = setTimeout(tick, pollDelay(polls))
    }

    function stopPolling() {
      if (poll) clearTimeout(poll)
      poll = null
    }

    function scheduleReopen() {
      if (reopen || disposed) return
      reopen = setTimeout(() => {
        reopen = null
        open()
      }, reconnectDelay(failures))
      failures += 1
    }

    // Closes by hand (never trusting the browser's fixed retry) and reopens
    // through the jittered backoff. Polling covers the gap unless the server
    // announced the close.
    function drop() {
      source?.close()
      source = null
      if (expectedClose) {
        needsLightResync = true
      } else {
        needsFullResync = true
        startPolling()
      }
      scheduleReopen()
    }

    // The tab suspects the stream is stale or gone: reconnect right away.
    function reconnectNow() {
      if (disposed) return
      source?.close()
      source = null
      if (reopen) clearTimeout(reopen)
      reopen = null
      needsFullResync = true
      failures = 0
      open()
    }

    async function diagnoseRefusal() {
      // One probe per outage is enough: the stream reopening says the rest.
      if (probed) return
      probed = true
      const status = await probeStatus(url, probes.signal)
      if (disposed || status === null) return
      // Another tab or device switched workspaces, or I was removed from this
      // one, or my session ended: run the recovery flow, which re-runs the
      // route guards.
      if (
        status === SESSION_GONE ||
        (workspace && WORKSPACE_REFUSED.has(status))
      ) {
        notifyWorkspaceChanged()
      }
    }

    function open() {
      if (disposed) return
      const stream = new EventSource(url)
      source = stream
      expectedClose = false
      lastEventAt = Date.now()
      let wasReady = false
      // Anything fetched after this point already read the server's state.
      const openedAt = Date.now()

      for (const frame of FRAMES) {
        stream.addEventListener(frame, () => {
          lastEventAt = Date.now()
        })
      }

      stream.addEventListener("ready", () => {
        wasReady = true
        failures = 0
        probed = false
        stopPolling()
        if (needsFullResync) {
          needsFullResync = false
          needsLightResync = false
          scheduleInvalidation(queryClient, allKeys(workspace), openedAt)
        } else if (needsLightResync) {
          needsLightResync = false
          scheduleInvalidation(queryClient, listKeys())
        }
      })

      stream.addEventListener("change", (event) => {
        const change = parseChange(event.data)
        // This tab made the change and already refreshed what it touched.
        if (change.origin === realtimeOrigin || change.topics.length === 0) {
          return
        }
        if (change.room === "workspace") {
          if (!workspace) return
          scheduleInvalidation(
            queryClient,
            keysForWorkspaceTopics(workspace, change.topics),
            null,
            change.targets
          )
          return
        }
        scheduleInvalidation(
          queryClient,
          keysForUserTopics(change.topics, workspace)
        )
        if (change.topics.includes("session")) schedule("workspaces")
        else if (needsSessionRefresh(change.topics)) schedule("user")
      })

      stream.addEventListener("resync", () => {
        scheduleInvalidation(queryClient, allKeys(workspace))
      })

      stream.addEventListener("max-age", () => {
        expectedClose = true
      })

      // Removed from the workspace (or it was deleted), or my account is gone:
      // refresh who I am and where I belong, and the workspace-recovery flow
      // moves me out.
      stream.addEventListener("revoked", () => {
        scheduleInvalidation(queryClient, [
          queryKeys.myWorkspaces,
          queryKeys.myInvitations,
          ...(workspace ? [queryKeys.current(workspace)] : []),
        ])
        schedule("workspaces")
        expectedClose = false
        drop()
      })

      stream.addEventListener("error", () => {
        if (source !== stream) return
        // An open that never reached `ready` may have been refused.
        if (!wasReady) void diagnoseRefusal()
        drop()
      })
    }

    // Silence for two heartbeats means a half-open socket the browser has
    // not noticed.
    const watchdog = setInterval(() => {
      if (!source || !isStreamStale(Date.now(), lastEventAt)) return
      expectedClose = false
      drop()
    }, WATCHDOG_TICK_MS)

    function onOnline() {
      reconnectNow()
    }

    function onVisibility() {
      if (document.hidden) {
        hiddenAt = Date.now()
        return
      }
      const wasHiddenAt = hiddenAt
      hiddenAt = null
      // A live stream needs nothing: TanStack's focus refetch covers the rest.
      if (shouldReconnectOnVisible(wasHiddenAt, Date.now(), lastEventAt)) {
        reconnectNow()
      }
    }

    window.addEventListener("online", onOnline)
    document.addEventListener("visibilitychange", onVisibility)
    open()

    return () => {
      disposed = true
      source?.close()
      stopPolling()
      clearInterval(watchdog)
      if (reopen) clearTimeout(reopen)
      probes.abort()
      window.removeEventListener("online", onOnline)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [workspaceId, queryClient, schedule])

  return children
}
