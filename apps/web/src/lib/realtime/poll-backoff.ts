import { POLL_MAX_MS, POLL_MS } from "@/lib/realtime/constants"

/** Wait before the next fallback poll, after `polls` of this outage: 30s, 60s, 120s, 120s... */
export function pollDelay(polls: number) {
  return Math.min(POLL_MS * 2 ** Math.max(0, polls), POLL_MAX_MS)
}
