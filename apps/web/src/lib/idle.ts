/**
 * Preloading code a click or a key will need must never compete with what the
 * first screen needs. On a slow network the main thread sits idle while the
 * first screen's chunks and data are still in flight, so "the browser is idle"
 * is not a sign that the first screen is done. `whenIdle` therefore holds its
 * tasks until `markFirstScreenReady()` is called (the first screen's data
 * arrived, or a page with no such request has rendered), and only then waits
 * for an idle moment. A hard limit releases them anyway if nothing signals.
 */
const FIRST_SCREEN_LIMIT_MS = 8000

let ready = false
const waiting = new Set<() => void>()

function runIdle(task: () => void, timeoutMs: number): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(task, { timeout: timeoutMs })
    return () => window.cancelIdleCallback(handle)
  }
  // Safari has no `requestIdleCallback`: a timer stands in.
  const handle = window.setTimeout(task, Math.min(timeoutMs, 300))
  return () => window.clearTimeout(handle)
}

/** The first screen has what it needs: deferred preloads may start. */
export function markFirstScreenReady() {
  if (ready) return
  ready = true
  for (const start of waiting) start()
  waiting.clear()
}

/** Whether `markFirstScreenReady` has been called (for `useSyncExternalStore`). */
export const isFirstScreenReady = () => ready

/** Calls `listener` once, when the first screen becomes ready. */
export function onFirstScreenReady(listener: () => void): () => void {
  if (ready) return () => {}
  waiting.add(listener)
  return () => {
    waiting.delete(listener)
  }
}

if (typeof window !== "undefined") {
  window.setTimeout(markFirstScreenReady, FIRST_SCREEN_LIMIT_MS)
}

/**
 * Runs `task` once the first screen is ready and the browser is idle (or
 * `timeoutMs` after that at the latest, so a busy page still gets it). Returns
 * a cancel function. Used to preload code that a click or a key will need.
 */
export function whenIdle(task: () => void, timeoutMs = 2000): () => void {
  if (ready) return runIdle(task, timeoutMs)

  let cancelIdle: (() => void) | null = null
  const start = () => {
    waiting.delete(start)
    cancelIdle = runIdle(task, timeoutMs)
  }
  waiting.add(start)
  return () => {
    waiting.delete(start)
    cancelIdle?.()
  }
}
