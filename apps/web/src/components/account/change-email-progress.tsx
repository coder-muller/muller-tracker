import { m, useReducedMotion } from "motion/react"

import { EASE_OUT_STRONG } from "@/lib/motion"

const TOTAL = 3

/**
 * Three quiet segments that fill (transform only, from the left) as the
 * person moves on; the one on screen is filled too. Short, so it never runs
 * under the dialog's close button. Needs a `LazyMotion` above it.
 */
export function ChangeEmailProgress({ current }: { current: 1 | 2 | 3 }) {
  const reduce = useReducedMotion() ?? false

  return (
    <ol
      aria-label={`Etapa ${current} de ${TOTAL}`}
      className="flex w-24 gap-1.5"
    >
      {Array.from({ length: TOTAL }, (_, index) => {
        const step = index + 1

        return (
          <li
            key={step}
            aria-current={step === current ? "step" : undefined}
            className="relative h-0.5 flex-1 overflow-hidden rounded-full bg-border"
          >
            <m.span
              className="absolute inset-0 origin-left rounded-full bg-foreground"
              initial={false}
              animate={{ scaleX: step <= current ? 1 : 0 }}
              transition={{
                duration: reduce ? 0.15 : 0.32,
                ease: EASE_OUT_STRONG,
              }}
            />
          </li>
        )
      })}
    </ol>
  )
}
