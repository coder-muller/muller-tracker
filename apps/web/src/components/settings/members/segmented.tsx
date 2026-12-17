import { useId, type KeyboardEvent } from "react"
import { m, useReducedMotion } from "motion/react"

import { cn } from "@workspace/ui/lib/utils"

import { EASE_OUT_STRONG } from "@/lib/motion"

export type SegmentOption<Value extends string> = {
  value: Value
  label: string
  disabled?: boolean
  title?: string
  /** Shows a state only: never chosen by the person (Personalizado). */
  passive?: boolean
}

/**
 * A radio group with one ink pill under the chosen segment. The pill is a
 * shared `layoutId` element, so it slides (200ms, ease-out-strong) from one
 * segment to the next and retargets if clicked again mid-move. Reduced
 * motion: no slide, the pill just appears.
 */
export function Segmented<Value extends string>({
  value,
  options,
  onChange,
  label,
  readOnly = false,
  tone = "ink",
  className,
}: {
  value: Value
  options: readonly SegmentOption<Value>[]
  onChange: (value: Value) => void
  label: string
  readOnly?: boolean
  /**
   * "ink" for the one choice that leads a screen; "quiet" (a raised white
   * pill) for controls repeated row after row, so a list doesn't turn black.
   */
  tone?: "ink" | "quiet"
  className?: string
}) {
  const ink = tone === "ink"
  const id = useId()
  const reduce = useReducedMotion() ?? false

  const interactive = options.filter(
    (option) => !option.disabled && !option.passive
  )
  const tabStop =
    interactive.find((option) => option.value === value)?.value ??
    interactive[0]?.value

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (readOnly) return
    const forward = event.key === "ArrowRight" || event.key === "ArrowDown"
    const backward = event.key === "ArrowLeft" || event.key === "ArrowUp"
    if (!forward && !backward) return
    event.preventDefault()
    const at = interactive.findIndex((option) => option.value === value)
    const next =
      interactive[
        (Math.max(at, 0) + (forward ? 1 : -1) + interactive.length) %
          interactive.length
      ]
    if (!next) return
    onChange(next.value)
    event.currentTarget
      .querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)
      ?.focus()
  }

  return (
    // oxlint-disable-next-line jsx-a11y/interactive-supports-focus
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        "relative grid auto-cols-fr grid-flow-col rounded-lg border bg-muted/60 p-0.5",
        className
      )}
    >
      {options.map((option) => {
        const selected = option.value === value
        const locked = readOnly || option.disabled || option.passive
        return (
          <button
            key={option.value}
            type="button"
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
            role="radio"
            aria-checked={selected}
            aria-disabled={locked || undefined}
            data-value={option.value}
            title={option.title}
            tabIndex={option.value === tabStop ? 0 : -1}
            onClick={() => {
              if (!locked && !selected) onChange(option.value)
            }}
            className={cn(
              "relative flex min-w-0 items-center justify-center rounded-md px-2 text-[13px] font-medium whitespace-nowrap transition-[color,scale] duration-150 ease-(--ease-out-strong) outline-none [-webkit-tap-highlight-color:transparent] focus-visible:ring-3 focus-visible:ring-ring/50",
              selected
                ? ink
                  ? "text-primary-foreground"
                  : "text-foreground"
                : "text-muted-foreground",
              locked
                ? "cursor-default"
                : "cursor-pointer select-none active:scale-[0.97] [@media(hover:hover)]:hover:text-foreground",
              selected &&
                !locked &&
                ink &&
                "[@media(hover:hover)]:hover:text-primary-foreground",
              option.disabled && !selected && "opacity-50"
            )}
          >
            {selected ? (
              <m.span
                layoutId={`${id}-pill`}
                aria-hidden
                transition={{
                  duration: reduce ? 0 : 0.2,
                  ease: EASE_OUT_STRONG,
                }}
                className={cn(
                  "absolute inset-0 rounded-md shadow-xs",
                  ink
                    ? "bg-primary"
                    : "bg-background ring-1 ring-foreground/10 dark:bg-muted",
                  readOnly && "opacity-60"
                )}
              />
            ) : null}
            <span className="relative truncate">{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}
