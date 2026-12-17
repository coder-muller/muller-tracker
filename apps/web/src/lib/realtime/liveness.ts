import { HIDDEN_RECONNECT_MS, STALE_MS } from "@/lib/realtime/constants"

/** True when no frame of any kind (ping included) arrived for too long. */
export function isStreamStale(now: number, lastEventAt: number) {
  return now - lastEventAt > STALE_MS
}

/**
 * A tab hidden for a while reconnects when shown, but only if its stream also
 * went quiet: a live one needs nothing, and the focus refetch of the queries
 * already covers what a hidden tab skipped.
 */
export function shouldReconnectOnVisible(
  hiddenAt: number | null,
  now: number,
  lastEventAt: number
) {
  return (
    hiddenAt !== null &&
    now - hiddenAt > HIDDEN_RECONNECT_MS &&
    isStreamStale(now, lastEventAt)
  )
}
