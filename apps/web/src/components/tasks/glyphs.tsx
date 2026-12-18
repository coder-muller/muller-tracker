import { Fragment, type ReactNode } from "react"

import { cn } from "@workspace/ui/lib/utils"

import { isSymbolKey, parseKeys } from "@/lib/tasks/kbd"
import type { TaskPriority, TaskStatus } from "@/lib/tasks/shared"

/** Every pane header shares this height, so their hairlines meet across columns. */
export const PANE_HEADER = "flex h-12 shrink-0 items-center border-b"

/** A property of the task, as a quiet button. */
export const PROP_CHIP =
  "flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted-foreground outline-none transition-[background-color,color] duration-150 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-muted data-[popup-open]:text-foreground max-md:h-9"

/** Linear-like status glyphs, drawn so they read at 14px. */
export function StatusIcon({
  status,
  className,
}: {
  status: TaskStatus
  className?: string
}) {
  const common = cn("size-3.5 shrink-0", className)
  if (status === "done") {
    return (
      <svg
        viewBox="0 0 14 14"
        aria-hidden
        className={cn(common, "text-foreground/80")}
      >
        <circle cx="7" cy="7" r="6.25" fill="currentColor" />
        <path
          d="M4.4 7.2 6.2 9l3.4-3.6"
          fill="none"
          stroke="var(--background)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  if (status === "approved") {
    return (
      <svg
        viewBox="0 0 14 14"
        aria-hidden
        className={cn(common, "text-emerald-500")}
      >
        <circle
          cx="7"
          cy="7"
          r="5.75"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M4.6 7.1 6.3 8.8l3.1-3.3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  if (status === "review") {
    return (
      <svg
        viewBox="0 0 14 14"
        aria-hidden
        className={cn(common, "text-amber-500")}
      >
        <circle
          cx="7"
          cy="7"
          r="5.75"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path d="M7 3.5A3.5 3.5 0 1 1 3.5 7H7Z" fill="currentColor" />
      </svg>
    )
  }
  if (status === "doing") {
    return (
      <svg
        viewBox="0 0 14 14"
        aria-hidden
        className={cn(common, "text-sky-500")}
      >
        <circle
          cx="7"
          cy="7"
          r="5.75"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path d="M7 3.5A3.5 3.5 0 0 1 7 10.5Z" fill="currentColor" />
      </svg>
    )
  }
  return (
    <svg
      viewBox="0 0 14 14"
      aria-hidden
      className={cn(common, "text-muted-foreground/70")}
    >
      <circle
        cx="7"
        cy="7"
        r="5.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray="2.4 1.6"
      />
    </svg>
  )
}

export function PriorityIcon({
  priority,
  className,
}: {
  priority: TaskPriority
  className?: string
}) {
  if (priority === "none") {
    return (
      <svg
        viewBox="0 0 14 14"
        aria-hidden
        className={cn("size-3.5 shrink-0 text-muted-foreground/60", className)}
      >
        <path
          d="M3 7h1.5M6.25 7h1.5M9.5 7H11"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    )
  }
  if (priority === "urgent") {
    return (
      <svg
        viewBox="0 0 14 14"
        aria-hidden
        className={cn("size-3.5 shrink-0 text-orange-500", className)}
      >
        <rect x="1" y="1" width="12" height="12" rx="3" fill="currentColor" />
        <path
          d="M7 4v3.6"
          stroke="#fff"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <circle cx="7" cy="9.9" r="0.9" fill="#fff" />
      </svg>
    )
  }
  const level = priority === "high" ? 3 : priority === "medium" ? 2 : 1
  return (
    <svg
      viewBox="0 0 14 14"
      aria-hidden
      className={cn("size-3.5 shrink-0 text-muted-foreground", className)}
    >
      {[0, 1, 2].map((i) => (
        <rect
          key={i}
          x={2 + i * 3.75}
          y={9 - i * 3}
          width="2.5"
          height={3 + i * 3}
          rx="0.75"
          fill="currentColor"
          opacity={i < level ? 1 : 0.25}
        />
      ))}
    </svg>
  )
}

const KEY_CAP =
  "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] border px-[5px] font-sans text-[11px] leading-none font-medium tabular-nums"

/** `default` sits on the page; `primary` on the solid button (reads as the button's own ink, not as a faded string). */
const KEY_TONE = {
  default:
    "bg-muted/60 text-muted-foreground shadow-[inset_0_-1px_0_color-mix(in_oklch,var(--foreground)_9%,transparent)]",
  primary:
    "border-transparent bg-[color-mix(in_oklch,var(--primary-foreground)_16%,transparent)] text-[color-mix(in_oklch,var(--primary-foreground)_72%,transparent)] shadow-[inset_0_-1px_0_color-mix(in_oklch,var(--primary-foreground)_18%,transparent)]",
} as const

/** The symbols are drawn a hair larger so they weigh the same as a letter. */
const SYMBOL_CAP = "px-0 text-[12px]"

function KeyCap({
  children,
  tone,
  className,
  "aria-hidden": hidden,
}: {
  children: ReactNode
  tone: keyof typeof KEY_TONE
  className?: string | undefined
  "aria-hidden"?: boolean | undefined
}) {
  const symbol = typeof children === "string" && isSymbolKey(children)
  return (
    <kbd
      aria-hidden={hidden}
      className={cn(KEY_CAP, KEY_TONE[tone], symbol && SYMBOL_CAP, className)}
    >
      {children}
    </kbd>
  )
}

/**
 * A shortcut as key caps: `⌘⇧↵` is one cap per key, 2px apart, and `J / K`
 * is two groups. A single key is just one cap. `className` goes on the outer
 * element, so a hint hides or fades as one piece. `aria-hidden` for a hint
 * inside a button or menu item, so its accessible name is only its label.
 */
export function Kbd({
  children,
  tone = "default",
  className,
  "aria-hidden": hidden,
}: {
  children: ReactNode
  tone?: keyof typeof KEY_TONE
  className?: string
  "aria-hidden"?: boolean
}) {
  if (typeof children !== "string") {
    return (
      <KeyCap tone={tone} className={className} aria-hidden={hidden}>
        {children}
      </KeyCap>
    )
  }
  const groups = parseKeys(children)
  if (groups.length === 1 && groups[0]?.length === 1) {
    return (
      <KeyCap tone={tone} className={className} aria-hidden={hidden}>
        {groups[0][0]}
      </KeyCap>
    )
  }
  return (
    <span
      aria-hidden={hidden}
      className={cn("inline-flex items-center gap-1 align-middle", className)}
    >
      {groups.map((caps, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- the groups never reorder
        <Fragment key={index}>
          {index > 0 ? (
            <span aria-hidden className="text-[11px] text-muted-foreground/60">
              /
            </span>
          ) : null}
          <kbd className="inline-flex items-center gap-[2px]">
            {caps.map((cap, capIndex) => (
              // oxlint-disable-next-line react/no-array-index-key -- the caps never reorder
              <KeyCap key={capIndex} tone={tone}>
                {cap}
              </KeyCap>
            ))}
          </kbd>
        </Fragment>
      ))}
    </span>
  )
}

/** How many tasks wait on you: the one count worth a glance. */
export function ReviewDot({
  count,
  className,
}: {
  count: number
  className?: string
}) {
  if (count === 0) return null
  return (
    <span
      className={cn(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-500/12 px-1.5 text-[11px] font-semibold text-amber-700 tabular-nums dark:text-amber-400",
        className
      )}
      aria-label={`${count} para revisar`}
    >
      {count}
    </span>
  )
}
