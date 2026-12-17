import { useRouterState } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"

import { cn } from "@workspace/ui/lib/utils"

/** A navigation quicker than this never shows the bar: no flash on fast hops. */
const SHOW_AFTER_MS = 300
/** Fill to the end, then fade: how long the finish takes before it resets. */
const FINISH_MS = 360

type Phase = "idle" | "loading" | "done"

/**
 * A hairline at the top of the page while a navigation waits on code or data
 * for longer than 300ms, so a slow connection never looks frozen.
 *
 * It creeps towards 80% on a long, strong ease-out (fast at first, then
 * crawling, since the real progress is unknown), fills the rest when the
 * route resolves, and fades out. Each phase is a CSS transition on transform
 * and opacity, so it stays smooth while the main thread parses the new
 * chunk. A navigation that starts during the fade restarts from empty
 * instead of shrinking back. Reduced motion: no travel, the bar fades in and
 * out at full width.
 */
export function RouteProgress() {
  const pending = useRouterState({
    select: (state) => state.status === "pending",
  })
  const [phase, setPhase] = useState<Phase>("idle")
  const phaseRef = useRef(phase)
  useEffect(() => {
    phaseRef.current = phase
  }, [phase])

  useEffect(() => {
    if (pending) {
      let frame = 0
      const show = window.setTimeout(() => {
        // Restarting mid-fade: snap back to empty first (idle has no
        // transition), then start creeping two frames later.
        if (phaseRef.current === "done") {
          setPhase("idle")
          frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => setPhase("loading"))
          })
        } else {
          setPhase("loading")
        }
      }, SHOW_AFTER_MS)
      // A navigation that ends before the bar starts creeping leaves it
      // idle: nothing scheduled may bring it back afterwards.
      return () => {
        window.clearTimeout(show)
        cancelAnimationFrame(frame)
      }
    }
    if (phaseRef.current === "idle") return undefined
    // Loading finishes; a fade cut short by a quick navigation resumes.
    if (phaseRef.current === "loading") setPhase("done")
    const reset = window.setTimeout(() => setPhase("idle"), FINISH_MS)
    return () => window.clearTimeout(reset)
  }, [pending])

  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-[100] h-0.5 origin-left bg-foreground",
        phase === "idle" && "scale-x-0 opacity-0 transition-none",
        phase === "loading" &&
          "scale-x-[0.8] opacity-100 transition-[scale,opacity] duration-[8000ms,150ms] ease-[var(--ease-out-strong)]",
        phase === "done" &&
          "scale-x-100 opacity-0 transition-[scale,opacity] delay-[0ms,150ms] duration-[200ms,200ms] ease-[var(--ease-out-strong)]",
        "motion-reduce:scale-x-100 motion-reduce:transition-opacity"
      )}
    />
  )
}
