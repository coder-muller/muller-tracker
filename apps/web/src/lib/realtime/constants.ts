/** Header every `/api/workspaces/*` mutation carries so the server can echo it back. */
export const REALTIME_ORIGIN_HEADER = "x-realtime-origin"

/** Signals arriving within this window share one refetch round. */
export const COALESCE_MS = 200

/** While the stream is down, the lists refetch this often. */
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

/**
 * Reconnect delay (exponential, jittered over 80% of its ceiling, so the
 * first window is 2 to 10 s) for a stream that was closed by hand.
 */
export const RECONNECT_BASE_MS = 10_000
export const RECONNECT_MAX_MS = 120_000

/** The most record ids one `change` frame names (`MAX_TARGETS` in the API). */
export const MAX_TARGETS = 100

/** Mirrors the server's topics (`apps/api/src/realtime/message.ts`). */
export const WORKSPACE_TOPICS = [
  "workspace",
  "members",
  "invitations",
  "audit",
  "projects",
  "tasks",
] as const
export const USER_TOPICS = [
  "workspaces",
  "session",
  "invitations",
  "account",
  "security",
] as const

export type WorkspaceTopic = (typeof WORKSPACE_TOPICS)[number]
export type UserTopic = (typeof USER_TOPICS)[number]

/** Which room a `change` frame came from. */
export type RealtimeChange =
  | {
      room: "workspace"
      topics: WorkspaceTopic[]
      origin: string | null
      /**
       * The ids of the members, invitations or tasks a change touched. Absent:
       * anything may have changed.
       */
      targets?: string[]
    }
  | { room: "user"; topics: UserTopic[]; origin: string | null }
