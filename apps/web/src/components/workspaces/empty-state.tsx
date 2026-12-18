import type { ComponentType, ReactNode } from "react"

import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import { cn } from "@workspace/ui/lib/utils"

/**
 * The one way the app says "nothing here yet": a quiet icon tile, a short
 * title, one line on what fills this place, and at most one action. Built on
 * shadcn's Empty so every empty list reads the same.
 *
 * `card` (the default) sits in a page as a dashed box; `plain` fills a pane
 * with no frame of its own, centered, for the Trilho's columns. Either one
 * fades in (opacity only, so it is gentle with reduced motion too).
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  variant = "card",
  className,
}: {
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  variant?: "card" | "plain"
  className?: string
}) {
  return (
    <Empty
      className={cn(
        "animate-quiet-fade",
        variant === "card"
          ? "rounded-xl border border-dashed bg-card/40 py-10"
          : "gap-3 px-6 py-16",
        className
      )}
    >
      <EmptyHeader className={variant === "plain" ? "gap-1" : undefined}>
        <EmptyMedia
          variant="icon"
          className={variant === "plain" ? "mb-2.5 rounded-xl" : undefined}
        >
          <Icon aria-hidden />
        </EmptyMedia>
        <EmptyTitle className="text-sm">{title}</EmptyTitle>
        {description ? (
          <EmptyDescription className="max-w-72 text-[13px] text-pretty">
            {description}
          </EmptyDescription>
        ) : null}
      </EmptyHeader>
      {action ? (
        // A thumb needs more than the compact desktop button.
        <EmptyContent className="max-md:[&_a]:h-10 max-md:[&_button]:h-10 max-md:[&_button]:px-4">
          {action}
        </EmptyContent>
      ) : null}
    </Empty>
  )
}
