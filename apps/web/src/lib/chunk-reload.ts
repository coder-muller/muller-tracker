/*
 * After a deploy the old build's hashed chunks are gone, so a tab that was
 * already open fails the next lazy import (a route, the event form...). That
 * is not a connection problem: the new build is one reload away. Reload once,
 * and only once in a short window, so a chunk that is really missing (or a
 * server that is down) cannot turn into a reload loop.
 */

const STORAGE_KEY = "chunk-reload-at"
/** A second failure inside this window means the reload did not fix it. */
const LOOP_WINDOW_MS = 10_000

// Wording differs per engine: Chrome/Edge, Safari, Firefox.
const CHUNK_ERROR =
  /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module/i

export function isChunkLoadError(error: unknown) {
  return (
    error instanceof Error &&
    (error instanceof TypeError || error.name === "ChunkLoadError") &&
    CHUNK_ERROR.test(error.message)
  )
}

type Env = {
  now: () => number
  reload: () => void
  storage: Pick<Storage, "getItem" | "setItem"> | null
}

const browser = (): Env => {
  let storage: Env["storage"] = null
  try {
    storage = window.sessionStorage
  } catch {
    // Blocked storage: no guard, so no reload (see reloadOnce).
  }
  return {
    now: Date.now,
    reload: () => window.location.reload(),
    storage,
  }
}

/**
 * Reloads unless it already did a moment ago. True when it reloaded. Without
 * working storage there is no way to tell a second failure from the first,
 * so it never reloads: the error screen (with its retry) is the safe fallback.
 */
function reloadOnce(env: Env = browser()) {
  const now = env.now()
  if (!env.storage) return false
  try {
    const last = Number(env.storage.getItem(STORAGE_KEY))
    if (Number.isFinite(last) && now - last < LOOP_WINDOW_MS) return false
    env.storage.setItem(STORAGE_KEY, String(now))
  } catch {
    // Storage threw (private mode, quota): same as no storage.
    return false
  }
  env.reload()
  return true
}

/** For error boundaries: reloads when `error` is a missing-chunk failure. */
export function reloadOnChunkError(error: unknown, env?: Env) {
  return isChunkLoadError(error) && reloadOnce(env)
}

/** Vite fires `vite:preloadError` when a dynamic import's chunk fails. */
export function watchChunkLoadErrors() {
  window.addEventListener("vite:preloadError", (event) => {
    // Offline, the chunk is not gone, the network is: a reload would only
    // drop what the person was doing. Let the error screen offer a retry.
    if (!navigator.onLine) return
    // Swallow the error only when the reload takes over; otherwise it
    // propagates to the route's error screen as usual.
    if (reloadOnce()) event.preventDefault()
  })
}
