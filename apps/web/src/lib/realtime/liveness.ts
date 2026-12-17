import { HIDDEN_RECONNECT_MS, STALE_MS } from "@/lib/realtime/constants"

/** True when no frame of any kind (ping included) arrived for too long. */
export function isStreamStale(now: number, lastEventAt: number) {
  return now - lastEventAt > STALE_MS
}

/** A tab hidden for a while may have lost frames or its socket silently. */
export function shouldReconnectOnVisible(hiddenAt: number | null, now: number) {
  return hiddenAt !== null && now - hiddenAt > HIDDEN_RECONNECT_MS
}
