import { m, useReducedMotion } from "motion/react"

import { cn } from "@workspace/ui/lib/utils"

import { EASE_OUT_STRONG } from "@/lib/motion"

const STEPS = ["Workspace", "Convites"] as const

/**
 * Real progress, not a label: two segments that fill (transform only, from
 * the left) as the person moves on. `current` is the 1-based step on screen;
 * `done` marks the last one as finished too.
 */
export function StepIndicator({
  current,
  done = false,
}: {
  current: 1 | 2
  done?: boolean
}) {
  const reduce = useReducedMotion() ?? false

  return (
    <ol
      aria-label={`Etapa ${current} de ${STEPS.length}`}
      className="mx-auto flex w-64 gap-2"
    >
      {STEPS.map((label, index) => {
        const step = index + 1
        const filled = step < current || (step === current && done)
        const active = step === current

        return (
          <li
            key={label}
            aria-current={active ? "step" : undefined}
            className="flex flex-1 flex-col gap-1.5"
          >
            <span className="relative h-0.5 overflow-hidden rounded-full bg-border">
              <m.span
                className="absolute inset-0 origin-left rounded-full bg-foreground"
                initial={false}
                animate={{
                  scaleX: filled ? 1 : active ? 0.5 : 0,
                  opacity: reduce && !filled && !active ? 0 : 1,
                }}
                transition={{
                  duration: reduce ? 0.15 : 0.32,
                  ease: EASE_OUT_STRONG,
                }}
              />
            </span>
            <span
              className={cn(
                "text-xs transition-colors duration-150",
                active || filled
                  ? "font-medium text-foreground"
                  : "text-muted-foreground"
              )}
            >
              {label}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
