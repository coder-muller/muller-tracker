import type { CSSProperties, MouseEvent, ReactNode } from "react"
import { IconX } from "@tabler/icons-react"
import { toast as sonner } from "sonner"

import { cn } from "@workspace/ui/lib/utils"

import "./toast.css"

export type ToastKind = "default" | "success" | "error" | "loading"

export type ToastAction = {
  label: ReactNode
  onClick: (event: MouseEvent<HTMLButtonElement>) => void
}

/**
 * Every toast of the app. Sonner keeps the stack, the swipe and the timer;
 * this is only what a toast looks like: the kind's mark, the words, the
 * action as a full-height segment, and a close button pinned to the corner
 * whose ring counts the time left. An error is a `role="alert"` (announced
 * at once); the rest are polite `status` notices.
 */
export function ToastCard({
  id,
  kind,
  title,
  description,
  action,
  duration,
  stamp,
}: {
  id: string | number
  kind: ToastKind
  title: ReactNode
  description?: ReactNode
  action?: ToastAction | undefined
  /** The toast's time on screen, in ms (Infinity while loading). */
  duration: number
  /** Changes on every show, so an update restarts the ring as Sonner restarts its timer. */
  stamp: number
}) {
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      aria-live={kind === "error" ? "assertive" : "polite"}
      aria-atomic="true"
      className={cn(
        "relative flex w-full items-stretch rounded-2xl border border-transparent bg-popover text-popover-foreground",
        "shadow-[0_0_0_1px_oklch(0_0_0/0.05),0_1px_2px_oklch(0_0_0/0.06),0_10px_28px_-8px_oklch(0_0_0/0.18),inset_0_1px_0_oklch(1_0_0/0.6)]",
        "dark:shadow-[0_0_0_1px_oklch(1_0_0/0.08),0_10px_28px_-8px_oklch(0_0_0/0.6),inset_0_1px_0_oklch(1_0_0/0.06)]"
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pr-2.5 pl-3 sm:py-3 sm:pl-3.5">
        <KindMark kind={kind} />
        <div className="flex min-w-0 flex-col gap-px">
          <span className="line-clamp-2 text-[13px] leading-snug font-[420] [overflow-wrap:anywhere]">
            {title}
          </span>
          {description ? (
            <span className="line-clamp-2 text-[12px] leading-snug [overflow-wrap:anywhere] text-muted-foreground">
              {description}
            </span>
          ) : null}
        </div>
      </div>
      {action ? (
        <button
          type="button"
          onClick={(event) => {
            action.onClick(event)
            // Like Sonner's own action: the call site may keep the toast open.
            if (!event.defaultPrevented) sonner.dismiss(id)
          }}
          className="group/action relative flex shrink-0 items-center justify-center rounded-r-[15px] border-l border-foreground/8 px-4 text-[13px] font-medium whitespace-nowrap transition-[background-color] duration-150 ease-out outline-none hover:bg-muted/60 focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:bg-muted"
        >
          <span className="transition-transform duration-150 ease-(--ease-out-strong) group-active/action:scale-[0.96]">
            {action.label}
          </span>
        </button>
      ) : null}
      <button
        type="button"
        aria-label="Fechar aviso"
        onClick={() => sonner.dismiss(id)}
        className={cn(
          "absolute -top-2 -right-2 grid size-6 place-items-center rounded-full bg-popover text-muted-foreground transition-[scale,color] duration-150 ease-(--ease-out-strong) outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.96] pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5",
          "shadow-[0_0_0_1px_oklch(0_0_0/0.06),0_2px_6px_-1px_oklch(0_0_0/0.14)] dark:shadow-[0_0_0_1px_oklch(1_0_0/0.1),0_2px_6px_-1px_oklch(0_0_0/0.5)]"
        )}
      >
        {Number.isFinite(duration) ? (
          <TimeRing key={stamp} duration={duration} />
        ) : null}
        <IconX aria-hidden className="size-3.5" stroke={2.25} />
      </button>
    </div>
  )
}

/** The time left, drawn around the close button. */
function TimeRing({ duration }: { duration: number }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 28 28"
      className="pointer-events-none absolute inset-0 -rotate-90"
    >
      <circle
        cx="14"
        cy="14"
        r="13"
        pathLength={1}
        style={{ animationDuration: `${duration}ms` } satisfies CSSProperties}
        className="toast-timer fill-none stroke-foreground/30 [stroke-width:1.5] [stroke-dasharray:1] [stroke-linecap:round]"
      />
    </svg>
  )
}

/**
 * The kind's mark. Loading, the check and the "!" share one box, so a
 * loading toast updated by id turns into its result in place.
 */
function KindMark({ kind }: { kind: ToastKind }) {
  if (kind === "default") return null
  return (
    <span
      aria-hidden
      className={cn(
        "relative grid size-5 shrink-0 place-items-center rounded-full transition-[background-color,color] duration-300 ease-(--ease-out-strong)",
        kind === "success" && "bg-emerald-600 text-white",
        kind === "error" && "bg-destructive text-white",
        kind === "loading" && "text-muted-foreground"
      )}
    >
      <svg
        viewBox="0 0 24 24"
        className={cn(
          "absolute inset-0 m-auto size-5 transition-opacity duration-200",
          kind === "loading" ? "opacity-100" : "opacity-0"
        )}
      >
        <circle
          cx="12"
          cy="12"
          r="8"
          className="fill-none stroke-current [stroke-width:2.5] opacity-25"
        />
        <circle
          cx="12"
          cy="12"
          r="8"
          pathLength={1}
          className={cn(
            "toast-spin fill-none stroke-current [stroke-width:2.5] [stroke-dasharray:0.3_1] [stroke-linecap:round]",
            // A result keeps the box, not the spin: no animation runs unseen.
            kind !== "loading" && "[animation:none]"
          )}
        />
      </svg>
      {kind === "success" ? (
        <svg viewBox="0 0 24 24" className="size-3">
          <path
            d="M5 12.5l4.2 4.2L19 7"
            pathLength={1}
            className="toast-draw fill-none stroke-current [stroke-width:3.2] [stroke-dasharray:1] [stroke-linecap:round] [stroke-linejoin:round]"
          />
        </svg>
      ) : null}
      {kind === "error" ? (
        <svg viewBox="0 0 24 24" className="size-3">
          <path
            d="M12 6.5v7"
            className="fill-none stroke-current [stroke-width:3.2] [stroke-linecap:round]"
          />
          <circle cx="12" cy="17.5" r="1.7" className="fill-current" />
        </svg>
      ) : null}
    </span>
  )
}
