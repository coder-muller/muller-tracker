import type { Context } from "hono"

import {
  HEARTBEAT_MS,
  RETRY_HINT_MS,
  STREAM_BACKLOG_LIMIT,
  STREAM_MAX_AGE_JITTER,
  STREAM_MAX_AGE_MS,
} from "./constants"

const encoder = new TextEncoder()

/** This stream's max age: 15 minutes, give or take 20%. */
export function streamMaxAge(random = Math.random()) {
  const spread = STREAM_MAX_AGE_MS * STREAM_MAX_AGE_JITTER
  return Math.round(STREAM_MAX_AGE_MS - spread + random * 2 * spread)
}

/** One named SSE frame with a JSON payload. */
export function sseFrame(event: string, data: unknown) {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

type BunServerLike = { timeout(request: Request, seconds: number): void }

function isBunServer(value: unknown): value is BunServerLike {
  return (
    typeof value === "object" &&
    value !== null &&
    "timeout" in value &&
    typeof value.timeout === "function"
  )
}

const PING = sseFrame("ping", {})

/**
 * One ticker for every stream of the process, not an interval per stream. It
 * runs while at least one stream is open.
 */
const heartbeats = new Set<(chunk: Uint8Array) => void>()
let heartbeatTimer: ReturnType<typeof setInterval> | null = null

function startHeartbeat(send: (chunk: Uint8Array) => void) {
  heartbeats.add(send)
  heartbeatTimer ??= setInterval(() => {
    // A stream that drops itself on a failed send leaves the set mid-walk.
    for (const beat of heartbeats) beat(PING)
  }, HEARTBEAT_MS)
}

function stopHeartbeat(send: (chunk: Uint8Array) => void) {
  heartbeats.delete(send)
  if (heartbeats.size === 0 && heartbeatTimer) {
    clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
}

export type SseControls = {
  /** Queues one frame; a reader that stopped reading is dropped instead. */
  send: (chunk: Uint8Array) => void
  /** Ends the stream (idempotent). */
  close: () => void
}

/**
 * A long-lived `text/event-stream` response with the guarantees every
 * stream of this API keeps: a `ping` frame every 25 s (one shared ticker for
 * the whole process), a `max-age` frame
 * and a close at about 15 minutes, 12 to 18 (authorization is resolved once, at connect, so
 * the browser reconnects and authenticates again), a reader that stalls is
 * dropped rather than buffered, and one teardown path for abort, max age, a
 * dead controller and the runtime cancelling the body.
 *
 * `subscribe` runs once the stream is open; it returns its release function,
 * or null when there is no room for it (the stream then closes without a
 * frame and the browser retries, where the caller's capacity check answers).
 * After it, a `retry:` hint and a `ready` frame go out.
 */
export function sseResponse(
  c: Context,
  subscribe: (controls: SseControls) => (() => void) | null
) {
  // Bun.serve closes any connection idle for `idleTimeout` seconds (default
  // 10), which is shorter than the 25 s heartbeat and would cut every stream.
  // Turning it off for this request alone keeps the protection for the rest.
  if (isBunServer(c.env)) c.env.timeout(c.req.raw, 0)

  const request = c.req.raw
  let closeStream: (() => void) | null = null

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      let release: (() => void) | null = null

      function close() {
        if (closed) return
        closed = true
        stopHeartbeat(send)
        clearTimeout(maxAge)
        request.signal.removeEventListener("abort", close)
        release?.()
        release = null
        try {
          controller.close()
        } catch {
          // Already closed by the runtime.
        }
      }

      function send(chunk: Uint8Array) {
        if (closed) return
        // A reader that stopped reading: drop it instead of buffering.
        if (
          controller.desiredSize !== null &&
          controller.desiredSize < STREAM_BACKLOG_LIMIT
        ) {
          close()
          return
        }
        try {
          controller.enqueue(chunk)
        } catch {
          close()
        }
      }

      startHeartbeat(send)
      const maxAge = setTimeout(() => {
        send(sseFrame("max-age", {}))
        close()
      }, streamMaxAge())
      closeStream = close

      const unsubscribe = subscribe({ send, close })
      if (!unsubscribe) {
        close()
        return
      }
      release = unsubscribe

      if (request.signal.aborted) {
        close()
        return
      }
      request.signal.addEventListener("abort", close)
      send(encoder.encode(`retry: ${RETRY_HINT_MS}\n\n`))
      send(sseFrame("ready", { at: Date.now() }))
    },
    cancel() {
      closeStream?.()
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Tells nginx-style proxies not to buffer; Traefik does not.
      "X-Accel-Buffering": "no",
    },
  })
}
