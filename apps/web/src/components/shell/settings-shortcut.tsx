import { useEffect } from "react"
import { useNavigate } from "@tanstack/react-router"

import { Kbd } from "@/components/tasks/glyphs"

/** ⌘⇧, on a Mac, Ctrl+Shift+, everywhere else. */
function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") return false
  const nav: Navigator & { userAgentData?: { platform?: string } } = navigator
  const platform = nav.userAgentData?.platform ?? nav.platform
  return /mac|iphone|ipad/i.test(platform)
}

/** True for the settings chord: the modifier, Shift and the comma key. */
export function isSettingsShortcut(
  event: Pick<
    KeyboardEvent,
    "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "code"
  >
): boolean {
  // `code`, not `key`: Shift turns the comma into "<" on some layouts.
  return (
    (event.metaKey || event.ctrlKey) &&
    event.shiftKey &&
    !event.altKey &&
    event.code === "Comma"
  )
}

/**
 * Opens the workspace settings from anywhere in the app shell. Like the other
 * modifier shortcuts (⌘0–⌘9) it works while typing and under an open menu: a
 * chord is never a character. Not while a dialog is open, though: leaving the
 * page there would throw away what was typed in it (a password, a code).
 */
export function useSettingsShortcut() {
  const navigate = useNavigate()

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.isComposing || !isSettingsShortcut(event)) {
        return
      }
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        return
      }
      event.preventDefault()
      void navigate({ to: "/settings" })
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [navigate])
}

/** The chord as key caps, next to "Configurações". Not on touch or a phone. */
export function SettingsShortcutHint() {
  const mac = isApplePlatform()
  return (
    <span
      aria-hidden
      className="ml-auto hidden items-center gap-[2px] sm:inline-flex pointer-coarse:hidden"
    >
      <Kbd>{mac ? "⌘" : "Ctrl"}</Kbd>
      <Kbd>{mac ? "⇧" : "Shift"}</Kbd>
      <Kbd>,</Kbd>
    </span>
  )
}
