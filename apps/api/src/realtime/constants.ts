/** The Postgres channel every API process LISTENs on and NOTIFYs to. */
export const REALTIME_CHANNEL = "tracker_realtime"

/**
 * A named `ping` frame this often keeps proxies from closing an idle stream
 * and lets the client tell a live stream from a silently dead one.
 */
export const HEARTBEAT_MS = 25_000

/** The `retry:` hint: how long a browser waits before reconnecting. */
export const RETRY_HINT_MS = 10_000

/**
 * A reader that stalls must not make the server buffer frames for the whole
 * max age: past this many frames queued beyond the stream's high-water mark
 * the stream is closed (the browser reconnects and refetches).
 */
export const STREAM_BACKLOG_LIMIT = -64

/**
 * A stream is authorized once, at connect. Ending it on a schedule bounds how
 * long a revoked session keeps receiving signals: the browser reconnects and
 * authenticates again.
 */
export const STREAM_MAX_AGE_MS = 15 * 60 * 1000

/**
 * Each stream's age is spread by this fraction either way (12 to 18 minutes),
 * so streams opened together (a deploy, a network blip) do not all end, and
 * reconnect, in the same second.
 */
export const STREAM_MAX_AGE_JITTER = 0.2

/** Ceiling on concurrent streams one process holds; the 1001st gets a 503. */
export const MAX_STREAMS = 1000

/** Concurrent streams one person may hold in this process (tabs, devices). */
export const MAX_STREAMS_PER_USER = 10

/** The listener checks its connection this often, with a NOTIFY to itself. */
export const LISTENER_PING_MS = 30_000

/** No notification (not even our own ping) for this long: the LISTEN is dead. */
export const LISTENER_STALE_MS = 80_000
