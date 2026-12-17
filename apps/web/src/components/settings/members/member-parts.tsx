import { useEffect, useState, type ReactNode } from "react"
import { IconCheck } from "@tabler/icons-react"

import { Badge } from "@workspace/ui/components/badge"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip"
import { cn } from "@workspace/ui/lib/utils"

import { useMediaQuery } from "@/hooks/use-media-query"

/** The one filled badge: whoever holds the workspace. `label` is renamable. */
export function OwnerBadge({
  label,
  className,
}: {
  label: string
  className?: string
}) {
  return (
    <Badge className={cn("max-w-32 min-w-0", className)}>
      <span className="truncate">{label}</span>
    </Badge>
  )
}

export function YouBadge() {
  return (
    <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] leading-none font-medium text-muted-foreground">
      Você
    </span>
  )
}

const COARSE = "(hover: none), (pointer: coarse)"

/** Whether the main input is a finger: there, nothing can be hovered. */
function useIsTouch() {
  return useMediaQuery(COARSE)
}

/**
 * Explains why a control is locked. A desktop gets a tooltip on hover or
 * focus; a touch screen has no hover, so the reason is plain text under the
 * control. No `reason` renders the children untouched.
 */
export function LockedHint({
  reason,
  children,
  className,
}: {
  reason: string | null | undefined
  children: ReactNode
  className?: string
}) {
  const touch = useIsTouch()

  if (!reason) return <>{children}</>

  if (touch) {
    return (
      <div className={cn("flex flex-col gap-1", className)}>
        {children}
        <span className="text-xs text-pretty text-muted-foreground">
          {reason}
        </span>
      </div>
    )
  }

  return (
    <TooltipProvider delay={200}>
      <Tooltip>
        <TooltipTrigger
          render={
            // Focusable so a keyboard can reach the reason of a disabled control.
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            <span tabIndex={0} className={cn("inline-flex", className)} />
          }
        >
          {children}
        </TooltipTrigger>
        <TooltipContent>{reason}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

const SAVED_MS = 1800

/**
 * A quiet "Salvo" that fades in for about 1.8s each time `version` changes
 * (changes save instantly; there is no Save button). Always occupies its
 * workspace, so it never shifts what is beside it.
 */
export function SavedIndicator({
  version,
  className,
}: {
  version: number
  className?: string
}) {
  const [seen, setSeen] = useState(version)
  const [visible, setVisible] = useState(false)

  if (seen !== version) {
    setSeen(version)
    setVisible(true)
  }

  // `seen` restarts the timer when the version changes while still visible.
  useEffect(() => {
    if (!visible) return undefined
    const timer = window.setTimeout(() => setVisible(false), SAVED_MS)
    return () => window.clearTimeout(timer)
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [visible, seen])

  return (
    <output
      className={cn(
        "inline-flex items-center gap-1 text-xs text-muted-foreground transition-opacity duration-150 ease-out-strong motion-reduce:transition-none",
        visible ? "opacity-100" : "opacity-0",
        className
      )}
    >
      <IconCheck aria-hidden className="size-3.5" />
      {visible ? "Salvo" : <span aria-hidden>Salvo</span>}
    </output>
  )
}
