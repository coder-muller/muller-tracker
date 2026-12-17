import type { ReactNode } from "react"

import { cn } from "@workspace/ui/lib/utils"

/**
 * The top of a screen: the page's one `h1`, a short line saying what the page
 * is for, and its primary action on the trailing side, centred on the
 * text. On a phone the action drops below and spans the full width.
 */
export function PageHeader({
  title,
  titleAside,
  description,
  actions,
  className,
}: {
  title: ReactNode
  /** A small control right after the title (a help icon), outside the `h1`. */
  titleAside?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <header
      className={cn(
        "flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6",
        className
      )}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        {titleAside ? (
          <div className="flex min-w-0 items-center gap-1.5">
            <h1 className="text-2xl font-semibold text-balance [overflow-wrap:anywhere]">
              {title}
            </h1>
            {titleAside}
          </div>
        ) : (
          <h1 className="text-2xl font-semibold text-balance [overflow-wrap:anywhere]">
            {title}
          </h1>
        )}
        {description ? (
          <p className="max-w-prose text-sm text-pretty text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:w-full max-sm:*:grow">
          {actions}
        </div>
      ) : null}
    </header>
  )
}
