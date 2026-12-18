import { useEffect, useLayoutEffect, useRef } from "react"

/**
 * Anything that holds focus and owns its own keys while it is open: plain keys
 * must not move the list behind it.
 */
const OVERLAYS =
  "[role=dialog], [role=alertdialog], [role=menu], [data-slot=drawer-popup], [data-slot=popover-content]"

function isTyping(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return (
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable
  )
}

export type ShortcutHandlers = {
  /** C */
  onNew: () => void
  /** P */
  onNewProject: () => void
  /** / */
  onSearch: () => void
  /** F */
  onFilters: () => void
  /** J / K (and the arrows): +1 or -1. */
  onMove: (delta: 1 | -1) => void
  /** S */
  onStatus: () => void
  /** H */
  onHistory: () => void
  /** [ */
  onToggleRail: () => void
  /** ? */
  onHelp: () => void
  /** Esc */
  onEscape: () => void
  /** ⌘0 */
  onAll: () => void
  /** ⌘1–⌘9: the nth project of the rail. */
  onProject: (index: number) => void
  /** A task is open (S and H need one). */
  hasTask: boolean
}

/**
 * The keyboard of the Trilho. Plain keys are ignored while typing or while a
 * menu, dialog or drawer is open (it owns its keys); ⌘0–⌘9 always work.
 */
export function useTrilhoShortcuts(handlers: ShortcutHandlers) {
  const latest = useRef(handlers)
  useLayoutEffect(() => {
    latest.current = handlers
  })

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const current = latest.current
      if ((event.metaKey || event.ctrlKey) && /^[0-9]$/.test(event.key)) {
        event.preventDefault()
        if (event.key === "0") current.onAll()
        else current.onProject(Number(event.key) - 1)
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.defaultPrevented) return
      // Holding J or K keeps walking; everything else fires once.
      if (event.repeat && !/^[jk]$/i.test(event.key)) return
      if (isTyping(event.target)) return
      if (document.querySelector(OVERLAYS)) return

      const key = event.key.toLowerCase()
      if (key === "j" || event.key === "ArrowDown") {
        event.preventDefault()
        current.onMove(1)
      } else if (key === "k" || event.key === "ArrowUp") {
        event.preventDefault()
        current.onMove(-1)
      } else if (key === "c") {
        event.preventDefault()
        current.onNew()
      } else if (key === "p") {
        event.preventDefault()
        current.onNewProject()
      } else if (event.key === "/") {
        event.preventDefault()
        current.onSearch()
      } else if (key === "f") {
        event.preventDefault()
        current.onFilters()
      } else if (key === "h" && current.hasTask) {
        event.preventDefault()
        current.onHistory()
      } else if (key === "s" && current.hasTask) {
        event.preventDefault()
        current.onStatus()
      } else if (event.key === "[") {
        current.onToggleRail()
      } else if (event.key === "Escape") {
        current.onEscape()
      } else if (event.key === "?") {
        current.onHelp()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
}
