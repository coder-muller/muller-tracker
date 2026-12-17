import { useEffect, type ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { queryKeys } from "@/lib/query-keys"
import { WATCHDOG_TICK_MS } from "@/lib/realtime/constants"
import { pollDelay } from "@/lib/realtime/poll-backoff"
import {
  allKeys,
  keysForTopics,
  parseChange,
  reconnectDelay,
  scheduleInvalidation,
} from "@/lib/realtime/invalidation"
import {
  isStreamStale,
  shouldReconnectOnVisible,
} from "@/lib/realtime/liveness"
import { realtimeOrigin } from "@/lib/realtime/origin"
import { notifyWorkspaceChanged } from "@/lib/workspaces/workspace-header"

const FRAMES = [
  "ready",
  "change",
  "resync",
  "revoked",
  "ping",
  "max-age",
] as const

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

/**
 * One EventSource per tab for the active workspace. The server only says that
 * something changed; the data is refetched through the normal, access-checked
 * queries. Not signed in, or no workspace: no stream.
 */
export function RealtimeProvider({
  workspaceId,
  children,
}: {
  workspaceId: string | null
  children: ReactNode
}) {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!workspaceId) return undefined
    const workspace = workspaceId
    const url = `/api/workspaces/realtime?workspace=${encodeURIComponent(workspace)}`

    let source: EventSource | null = null
    let disposed = false
    // Signals may have been missed (or queries fetched before the stream was
    // up): the next `ready` refetches the whole workspace scope. The first
    // connect starts out needing it when any workspace query is already cached.
    let needsResync = hasWorkspaceData()
    // The server closed at max-age on purpose: no outage, so no polling.
    let expectedClose = false
    let failures = 0
    let lastEventAt = Date.now()
    let hiddenAt: number | null = document.hidden ? Date.now() : null
    let poll: ReturnType<typeof setTimeout> | null = null
    let reopen: ReturnType<typeof setTimeout> | null = null
    const probes = new AbortController()

    function hasWorkspaceData() {
      return queryClient
        .getQueryCache()
        .findAll({ queryKey: [...queryKeys.workspaceScope, workspace] })
        .some((query) => query.state.dataUpdatedAt > 0)
    }

    // The first poll comes after POLL_MS, so a brief outage behaves as
    // before; a long one backs off (30s, 60s, 120s, ...) to spare the API.
    function startPolling() {
      if (poll) return
      let polls = 0
      const tick = () => {
        scheduleInvalidation(queryClient, allKeys(workspace))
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
      needsResync = true
      if (!expectedClose) startPolling()
      scheduleReopen()
    }

    // The tab suspects the stream is stale or gone: reconnect right away.
    function reconnectNow() {
      if (disposed) return
      source?.close()
      source = null
      if (reopen) clearTimeout(reopen)
      reopen = null
      needsResync = true
      failures = 0
      open()
    }

    async function diagnoseRefusal() {
      const status = await probeStatus(url, probes.signal)
      if (disposed) return
      // Another tab or device switched workspaces, or the session ended
      // (signed out elsewhere, suspended): the guards decide where to go.
      if (status === 409 || status === 401) notifyWorkspaceChanged()
    }

    function open() {
      if (disposed) return
      const stream = new EventSource(url)
      source = stream
      expectedClose = false
      lastEventAt = Date.now()
      let wasReady = false

      for (const frame of FRAMES) {
        stream.addEventListener(frame, () => {
          lastEventAt = Date.now()
        })
      }

      stream.addEventListener("ready", () => {
        wasReady = true
        failures = 0
        stopPolling()
        if (needsResync) {
          needsResync = false
          scheduleInvalidation(queryClient, allKeys(workspace))
        }
      })

      stream.addEventListener("change", (event) => {
        const { topics, origin } = parseChange(event.data)
        // This tab made the change and already refreshed what it touched.
        if (origin === realtimeOrigin || topics.length === 0) return
        scheduleInvalidation(queryClient, keysForTopics(workspace, topics))
      })

      stream.addEventListener("resync", () => {
        scheduleInvalidation(queryClient, allKeys(workspace))
      })

      stream.addEventListener("max-age", () => {
        expectedClose = true
      })

      // Removed from the workspace (or it was deleted, or my sessions ended):
      // refresh who I am and where I belong, and the workspace-recovery flow
      // moves me out.
      stream.addEventListener("revoked", () => {
        scheduleInvalidation(queryClient, [
          queryKeys.myWorkspaces,
          queryKeys.current(workspace),
        ])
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
      if (shouldReconnectOnVisible(wasHiddenAt, Date.now())) reconnectNow()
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
  }, [workspaceId, queryClient])

  return children
}
