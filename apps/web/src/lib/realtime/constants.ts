/** Header every `/api/workspaces/*` mutation carries so the server can echo it back. */
export const REALTIME_ORIGIN_HEADER = "x-realtime-origin"

/** Signals arriving within this window share one refetch round. */
export const COALESCE_MS = 200

/** While the stream is down, the workspace refetches this often. */
export const POLL_MS = 30_000

/** The poll interval doubles on each poll of an outage, up to this. */
export const POLL_MAX_MS = 120_000

/** The server sends a `ping` frame this often. */
export const HEARTBEAT_MS = 25_000

/** Two heartbeats plus slack with no frame at all: the stream is dead. */
export const STALE_MS = 2 * HEARTBEAT_MS + 5_000

/** How often the watchdog checks for silence. */
export const WATCHDOG_TICK_MS = 5_000

/** A tab hidden longer than this reconnects and resyncs when shown again. */
export const HIDDEN_RECONNECT_MS = 60_000

/** Reconnect delay (exponential, jittered) for a stream that was closed by hand. */
export const RECONNECT_BASE_MS = 5_000
export const RECONNECT_MAX_MS = 120_000

/** What a `change` frame can say changed; see the API's `realtime/message.ts`. */
export const REALTIME_TOPICS = [
  "workspace",
  "members",
  "invitations",
  "me",
] as const

export type RealtimeTopic = (typeof REALTIME_TOPICS)[number]
