import { useEffect, useRef } from "react"

/**
 * Moves focus to the step's first field once it mounts. On the page's first
 * step, a touch screen is left alone (the keyboard would cover the form), so
 * pass `touchSafe`; later steps follow a tap and always take focus.
 */
export function useFocusFirstField(
  focus: () => void,
  { touchSafe = false }: { touchSafe?: boolean } = {}
) {
  const focusRef = useRef(focus)

  useEffect(() => {
    if (touchSafe && !window.matchMedia("(pointer: fine)").matches) return

    focusRef.current()
  }, [touchSafe])
}
