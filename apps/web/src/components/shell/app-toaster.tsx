import { useEffect, type CSSProperties } from "react"

import { Toaster } from "@workspace/ui/components/sonner"

import { useTheme } from "@/components/theme-provider"
import { TOAST_DURATION } from "@/lib/toast"

/** Sonner sizes its stack from `--width`; the same 356px as its default toasts. */
const STYLE: CSSProperties & Record<"--width", string> = { "--width": "356px" }

/** The page is edge to edge (`viewport-fit=cover`): keep clear of the home bar and the notch. */
const GUTTER = 12
const SAFE = (side: "bottom" | "left" | "right") =>
  `calc(env(safe-area-inset-${side}, 0px) + ${GUTTER}px)`

/**
 * The one toaster. Sonner resolves "system" itself, so the choice passes
 * through. Toasts draw themselves (`ToastCard`), so Sonner adds no styles:
 * 356px in the corner on a desktop, the full width at the bottom on a phone.
 */
export function AppToaster() {
  const { theme } = useTheme()

  // Sonner always pauses its timer while the page is away; the ring follows.
  useEffect(() => {
    const root = document.documentElement
    const sync = () => {
      if (document.hidden) root.dataset.pageHidden = ""
      else delete root.dataset.pageHidden
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    return () => {
      document.removeEventListener("visibilitychange", sync)
      delete root.dataset.pageHidden
    }
  }, [])

  return (
    <Toaster
      theme={theme}
      position="bottom-right"
      duration={TOAST_DURATION}
      visibleToasts={3}
      // Above the review footer (36px buttons, 10px padding), so a toast never
      // covers Devolver or Aprovar right after one of them is pressed.
      offset={{ bottom: 72, right: 24 }}
      // On a phone the action footer (44px buttons, 10px padding) sits at the
      // bottom: a toast there would cover the button pressed again next.
      mobileOffset={{
        bottom: `calc(${SAFE("bottom")} + 64px)`,
        left: SAFE("left"),
        right: SAFE("right"),
      }}
      gap={12}
      // Unstyled toasts get no width from Sonner on a desktop (below 600px it
      // spans the screen itself), so each one takes the stack's 356px.
      toastOptions={{ unstyled: true, className: "min-[600px]:w-(--width)" }}
      style={STYLE}
    />
  )
}
