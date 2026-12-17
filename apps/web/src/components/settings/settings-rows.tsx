import { useId, type ReactNode } from "react"

import { cn } from "@workspace/ui/lib/utils"

/**
 * A group of settings: a small heading, then one card holding a row per
 * setting, separated by hairlines. Rows never become cards of their own.
 */
export function SettingsGroup({
  heading,
  children,
  className,
}: {
  heading: ReactNode
  children: ReactNode
  className?: string
}) {
  const headingId = useId()

  return (
    <section
      aria-labelledby={headingId}
      className={cn("flex flex-col", className)}
    >
      <h2 id={headingId} className="mb-2.5 px-0.5 text-sm font-medium">
        {heading}
      </h2>
      <div className="divide-y overflow-hidden rounded-xl border bg-card text-card-foreground">
        {children}
      </div>
    </section>
  )
}

/**
 * One setting: what it is and what it does on the leading side, its value or
 * control on the trailing side. On a phone the control drops below the text
 * and takes the full width, unless the row is `inline` (a few compact
 * controls, like the logo's, that fit beside the text at any width).
 */
export function SettingsRow({
  label,
  description,
  inline = false,
  children,
  className,
}: {
  label?: ReactNode
  description?: ReactNode
  inline?: boolean
  children?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "flex min-h-17 px-4 py-4 sm:flex-row sm:items-center sm:gap-6 sm:px-5",
        inline ? "flex-row items-center gap-3" : "flex-col gap-3",
        className
      )}
    >
      {label || description ? (
        <div className="min-w-0 flex-1">
          {label ? <p className="text-sm font-medium">{label}</p> : null}
          {description ? (
            <p className="mt-0.5 max-w-prose text-[13px] text-pretty text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
      ) : null}
      {children ? (
        <div
          className={cn(
            "flex min-w-0 shrink-0 items-center gap-1 sm:justify-end",
            !inline && "max-sm:w-full"
          )}
        >
          {children}
        </div>
      ) : null}
    </div>
  )
}
