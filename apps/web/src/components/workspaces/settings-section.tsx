import { useId, type ReactNode } from "react"

import { cn } from "@workspace/ui/lib/utils"

/**
 * One setting of a settings screen, Linear-style: a small group heading
 * above, then a card whose first row reads left to right (what it is and
 * what it does, then its control on the trailing side). Anything more
 * (a list, a form) hangs below that row, behind a hairline.
 *
 * `tone="danger"` is for irreversible actions only: it tints the card's
 * hairline, never its fill; the action itself carries the red.
 */
export function SettingsSection({
  heading,
  title,
  description,
  note,
  footer,
  tone = "default",
  className,
  children,
}: {
  /** The group label above the card, e.g. "Zona de perigo". */
  heading?: ReactNode
  title: ReactNode
  description?: ReactNode
  /**
   * A line about the control's state (why it is off, a failed load), under
   * the description: never beside the control, where it would squeeze the
   * title on a desktop.
   */
  note?: ReactNode
  /** The row's control(s), on the trailing side. */
  footer?: ReactNode
  tone?: "default" | "danger"
  className?: string
  children?: ReactNode
}) {
  const titleId = useId()
  const Title = heading ? "h3" : "h2"

  return (
    <section
      aria-labelledby={titleId}
      className={cn("flex flex-col", className)}
    >
      {heading ? (
        <h2 className="mb-2.5 px-0.5 text-sm font-medium">{heading}</h2>
      ) : null}
      <div
        className={cn(
          "overflow-hidden rounded-xl border bg-card text-card-foreground",
          tone === "danger" && "border-destructive/25"
        )}
      >
        <div className="flex min-h-17 flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-6 sm:px-5">
          <div className="min-w-0 flex-1">
            <Title id={titleId} className="text-sm font-medium">
              {title}
            </Title>
            {description ? (
              <p className="mt-0.5 max-w-prose text-[13px] text-pretty text-muted-foreground">
                {description}
              </p>
            ) : null}
            {note ? (
              <div className="mt-2 text-[13px] text-pretty text-muted-foreground">
                {note}
              </div>
            ) : null}
          </div>
          {footer ? (
            // On a phone the controls fill the card's width instead of
            // sitting small on the leading edge.
            <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:w-full max-sm:*:grow sm:justify-end">
              {footer}
            </div>
          ) : null}
        </div>
        {children ? <div className="border-t">{children}</div> : null}
      </div>
    </section>
  )
}
