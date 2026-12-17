import { useEffect, useState } from "react"
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import type { ActivityMetric, ActivityRange } from "api/admin-activity"

import { api, unwrap } from "@/lib/api"
import { queryKeys } from "@/lib/query-keys"
import { WATCHDOG_TICK_MS } from "@/lib/realtime/constants"
import {
  reconnectDelay,
  scheduleInvalidation,
} from "@/lib/realtime/invalidation"
import { isStreamStale } from "@/lib/realtime/liveness"

function fetchActivity(
  range: ActivityRange,
  metric: ActivityMetric,
  tz: string,
  signal: AbortSignal
) {
  return unwrap(
    api.api.admin.activity.$get(
      { query: { range, metric, tz } },
      { init: { signal } }
    )
  )
}

export type ActivityReport = Awaited<ReturnType<typeof fetchActivity>>

/** The browser's zone: the one every date on the page is drawn in. */
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/**
 * One period's counts for one metric. Changing either keeps the old report
 * on screen (`isPlaceholderData`) until the new one lands, so the chart dims
 * instead of flashing a skeleton.
 */
export function useAdminActivity(range: ActivityRange, metric: ActivityMetric) {
  const tz = timeZone()
  return useQuery({
    queryKey: queryKeys.adminActivityReport(range, metric, tz),
    queryFn: ({ signal }) => fetchActivity(range, metric, tz, signal),
    placeholderData: keepPreviousData,
    staleTime: 0,
    // The stream's reopen on a shown tab refetches already.
    refetchOnWindowFocus: false,
    // A safety net while the period is still open: a few audited changes
    // (an ownership transfer, an account removed) do not publish to the
    // stream.
    refetchInterval: (query) => {
      const report = query.state.data
      return report && report.end > Date.now() ? 60_000 : false
    },
  })
}

/**
 * How many times the same period's total has grown since it was first seen.
 * It changes only when a refetch lands with a higher total for the same
 * range and metric, so a mark can react to the data and not to the frame;
 * switching period or metric, or a smaller total, never counts.
 */
export function useTotalPulse(report: ActivityReport | undefined) {
  const [seen, setSeen] = useState<{
    range: string
    metric: string
    total: number
    pulse: number
  } | null>(null)
  if (
    report &&
    (seen?.range !== report.range ||
      seen.metric !== report.metric ||
      seen.total !== report.total)
  ) {
    const grew =
      seen !== null &&
      seen.range === report.range &&
      seen.metric === report.metric &&
      report.total > seen.total
    setSeen({
      range: report.range,
      metric: report.metric,
      total: report.total,
      pulse: (seen?.pulse ?? 0) + (grew ? 1 : 0),
    })
  }
  return seen?.pulse ?? 0
}

const FRAMES = ["ready", "activity", "resync", "ping", "max-age"] as const

export type StreamState = "live" | "reconnecting"

/**
 * Listens for "something changed" while `enabled` and the tab is visible, and
 * refetches the reports. The stream carries no data: every number still comes
 * through the access-checked query. The browser's own retry is never trusted:
 * a failed stream is closed by hand and reopened through a jittered backoff;
 * a silent one is closed by the watchdog; a hidden tab closes it and a shown
 * one reopens it and refetches what it missed.
 */
export function useAdminActivityStream(enabled: boolean): {
  state: StreamState
} {
  const queryClient = useQueryClient()
  const [state, setState] = useState<StreamState>("live")

  useEffect(() => {
    if (!enabled) return undefined

    let source: EventSource | null = null
    let reopen: ReturnType<typeof setTimeout> | null = null
    let failures = 0
    let lastEventAt = Date.now()
    // Frames may have been missed: the next `ready` refetches.
    let needsResync = false
    let expectedClose = false
    let disposed = false

    const refetch = () =>
      scheduleInvalidation(queryClient, [queryKeys.adminActivity])

    function close() {
      source?.close()
      source = null
      if (reopen) clearTimeout(reopen)
      reopen = null
    }

    function drop() {
      const expected = expectedClose
      close()
      needsResync = true
      if (!expected) setState("reconnecting")
      if (document.hidden || disposed) return
      reopen = setTimeout(
        () => {
          reopen = null
          open()
        },
        reconnectDelay(expected ? 0 : failures)
      )
      if (!expected) failures += 1
    }

    function open() {
      if (disposed || document.hidden || source) return
      const stream = new EventSource("/api/admin/activity/stream")
      source = stream
      expectedClose = false
      lastEventAt = Date.now()

      for (const frame of FRAMES) {
        stream.addEventListener(frame, () => {
          lastEventAt = Date.now()
        })
      }
      // The backoff is forgiven only once the stream has proved it stays up
      // (its first heartbeat), not on `ready`: a proxy that drops it right
      // after would otherwise reconnect at the shortest delay forever.
      stream.addEventListener("ping", () => {
        failures = 0
      })
      stream.addEventListener("ready", () => {
        setState("live")
        if (needsResync) {
          needsResync = false
          refetch()
        }
      })
      stream.addEventListener("activity", refetch)
      stream.addEventListener("resync", refetch)
      stream.addEventListener("max-age", () => {
        expectedClose = true
      })
      stream.addEventListener("error", () => {
        if (source === stream) drop()
      })
    }

    // Silence for two heartbeats is a half-open socket the browser has not
    // noticed.
    const watchdog = setInterval(() => {
      if (!source || !isStreamStale(Date.now(), lastEventAt)) return
      expectedClose = false
      drop()
    }, WATCHDOG_TICK_MS)

    function onVisibility() {
      if (document.hidden) {
        close()
        return
      }
      needsResync = true
      failures = 0
      open()
    }

    document.addEventListener("visibilitychange", onVisibility)
    open()

    return () => {
      disposed = true
      close()
      clearInterval(watchdog)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [enabled, queryClient])

  return { state }
}
