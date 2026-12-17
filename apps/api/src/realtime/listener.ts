import postgres from "postgres"

import { getEnv } from "../env"
import {
  LISTENER_PING_MS,
  LISTENER_STALE_MS,
  REALTIME_CHANNEL,
} from "./constants"
import { encodeNotification, parseNotification } from "./message"
import { dispatch, resyncAll } from "./rooms"

type ListenerState = {
  started: boolean
  client: ReturnType<typeof postgres> | null
  /** A retry is already scheduled; nothing else may start one. */
  retrying: boolean
  attempt: number
  lastSeenAt: number
}

// On globalThis so `bun --hot` does not start a second listener.
const globalRef = globalThis as typeof globalThis & {
  trackerRealtimeListener?: ListenerState
}

const BASE_DELAY_MS = 1_000
const MAX_DELAY_MS = 30_000

/** Exponential backoff with jitter, so replicas do not retry in lockstep. */
export function backoffDelay(attempt: number, random = Math.random()) {
  const ceiling = Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS)
  return Math.round(ceiling / 2 + (random * ceiling) / 2)
}

function stateOf(): ListenerState {
  globalRef.trackerRealtimeListener ??= {
    started: false,
    client: null,
    retrying: false,
    attempt: 0,
    lastSeenAt: Date.now(),
  }
  return globalRef.trackerRealtimeListener
}

function connect(state: ListenerState) {
  // Its own client with a single connection: LISTEN holds a connection for as
  // long as the process lives, so it must never come out of the query pool.
  const client = postgres(getEnv().DATABASE_URL, {
    max: 1,
    connection: { TimeZone: "UTC" },
    onnotice: () => {},
  })
  state.client = client
  // A connecting client has heard nothing yet: the watchdog must not count
  // the silence from before it existed against it.
  state.lastSeenAt = Date.now()

  client
    .listen(
      REALTIME_CHANNEL,
      (payload) => {
        if (state.client !== client) return
        state.lastSeenAt = Date.now()
        // Proof the new connection works: only now is the backoff forgiven.
        state.attempt = 0
        const notification = parseNotification(payload)
        if (notification) dispatch(notification)
      },
      // Runs on the first LISTEN and again each time postgres.js manages to
      // re-establish it after a drop. Either way streams that are already open
      // may have missed notifications (at boot there are none, so it is free).
      () => {
        if (state.client !== client) return
        state.lastSeenAt = Date.now()
        resyncAll()
      }
    )
    .catch((error: unknown) => {
      // A client already replaced by a restart reports its own teardown.
      if (state.client !== client) return
      console.error(
        "[realtime] listen failed:",
        error instanceof Error ? error.name : "unknown"
      )
      void restart(state)
    })
}

async function restart(state: ListenerState) {
  if (state.retrying) return
  state.retrying = true

  const old = state.client
  state.client = null
  // postgres.js cannot tell us its listen connection died for good, so the
  // old client is torn down and a fresh one built after the backoff.
  await old?.end({ timeout: 1 }).catch(() => {})

  const delay = backoffDelay(state.attempt)
  state.attempt += 1
  setTimeout(() => {
    state.retrying = false
    connect(state)
  }, delay).unref()
}

/**
 * The self-ping goes through the LISTEN connection itself, not the shared
 * query pool: a saturated pool must not make a healthy LISTEN look dead.
 */
async function pingThroughListener(state: ListenerState) {
  const client = state.client
  if (!client) return
  try {
    await client.notify(REALTIME_CHANNEL, encodeNotification({ kind: "ping" }))
  } catch {
    // A broken connection shows up as silence, which the watchdog handles.
  }
}

/**
 * Starts this process's one LISTEN connection (idempotent). A NOTIFY to
 * ourselves every 30 s proves the connection is alive: postgres.js re-listens
 * by itself after most drops, but if that fails silently the channel would go
 * deaf, so no traffic for 80 s rebuilds the connection with backoff.
 */
export function startRealtimeListener() {
  const state = stateOf()
  if (state.started) return
  state.started = true

  connect(state)
  setInterval(() => {
    void pingThroughListener(state)
    if (state.client && Date.now() - state.lastSeenAt > LISTENER_STALE_MS) {
      console.error("[realtime] listener went quiet, reconnecting")
      void restart(state)
    }
  }, LISTENER_PING_MS).unref()
}
