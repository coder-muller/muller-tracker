import { useEffect, useState } from "react"

/**
 * `value`, once it has stopped changing for `delay` ms. With `immediate` the
 * wait is skipped and `value` is returned as it is.
 */
export function useDebounced<T>(value: T, delay: number, immediate = false): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timer = immediate
      ? undefined
      : window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(timer)
  }, [value, delay, immediate])

  return immediate ? value : debounced
}
