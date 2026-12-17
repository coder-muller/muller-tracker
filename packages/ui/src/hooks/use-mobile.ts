import { useSyncExternalStore } from "react"

const MOBILE_BREAKPOINT = 768
const QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

let mql: MediaQueryList | undefined

/** Created once, on first use in the browser (never during SSR). */
function getMql(): MediaQueryList {
  mql ??= window.matchMedia(QUERY)
  return mql
}

function subscribe(onChange: () => void) {
  const list = getMql()
  list.addEventListener("change", onChange)
  return () => list.removeEventListener("change", onChange)
}

function getSnapshot() {
  return getMql().matches
}

/** Whether the viewport is phone-sized, kept in sync without an effect. */
export function useIsMobile() {
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
