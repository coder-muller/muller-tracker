/**
 * The task the detail was just handed to after a review (approve, send back,
 * or "Abrir" on the toast). Only that arrival animates and takes focus: J/K
 * and clicks in the list stay instant and keep the focus where it is.
 */
let pending: string | null = null

/** Long enough for the navigation to land, short enough to never go stale. */
const LIFETIME_MS = 1000

export function markHandoff(taskId: string) {
  pending = taskId
  setTimeout(() => {
    if (pending === taskId) pending = null
  }, LIFETIME_MS)
}

/** Read without spending it (render). */
export function isHandoff(taskId: string) {
  return pending === taskId
}

/** Spend it (effect): true once, for the task that was handed to. */
export function takeHandoff(taskId: string) {
  if (pending !== taskId) return false
  pending = null
  return true
}

/** The toast of a review, so a failed write can take it back. */
export function handoffToastId(taskId: string) {
  return `handoff-${taskId}`
}
