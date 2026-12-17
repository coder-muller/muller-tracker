import { useSyncExternalStore } from "react"

const MINUTE = 60_000

/**
 * One shared clock for the screens that show relative time: a single timeout aligned to the next
 * minute boundary, paused while the tab is hidden. Components subscribe with
 * `useSyncExternalStore`, so only the ones whose snapshot changed re-render
 * (a row's time every minute).
 */
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined

function notify() {
  for (const listener of listeners) {
    listener()
  }
}

function schedule() {
  clearTimeout(timer)
  if (document.hidden || listeners.size === 0) {
    return
  }
  // A few ms past the boundary so `Date.now()` is surely in the new minute.
  timer = setTimeout(
    () => {
      notify()
      schedule()
    },
    MINUTE - (Date.now() % MINUTE) + 20
  )
}

function onVisibilityChange() {
  if (!document.hidden) {
    // Slept through some minutes: catch up right away.
    notify()
  }
  schedule()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    document.addEventListener("visibilitychange", onVisibilityChange)
  }
  schedule()

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisibilityChange)
    }
  }
}

const minuteSnapshot = () => Math.floor(Date.now() / MINUTE)

/** The current minute as an epoch-minute number; changes once a minute. */
export function useMinute(): number {
  return useSyncExternalStore(subscribe, minuteSnapshot, () => 0)
}

export function minuteToDate(minute: number): Date {
  return new Date(minute * MINUTE)
}
