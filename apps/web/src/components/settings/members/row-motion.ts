import type { Variants } from "motion/react"

import { EASE_OUT_STRONG } from "@/lib/motion"

/**
 * One entrance and one exit for every row of this screen. A row that leaves
 * fades (and shrinks 2%) in 160ms while it is taken out of the flow
 * (`AnimatePresence mode="popLayout"`), and its siblings slide into the gap
 * with the `layout` transition. A row that arrives rises 4px and fades in
 * 200ms; all rows that arrive together do so together, with no stagger.
 * `custom` is `true` while the list is being filtered by the search, where
 * rows must vanish at once. Reduced motion: opacity only.
 */
export function rowVariants(reduce: boolean): Variants {
  return {
    hidden: reduce ? { opacity: 0 } : { opacity: 0, y: 4 },
    show: {
      opacity: 1,
      y: 0,
      transition: { duration: 0.2, ease: EASE_OUT_STRONG },
    },
    exit: (instant: boolean) =>
      instant
        ? { opacity: 0, transition: { duration: 0 } }
        : {
            opacity: 0,
            ...(reduce ? {} : { scale: 0.98 }),
            transition: { duration: 0.16, ease: EASE_OUT_STRONG },
          },
  }
}

export const LAYOUT_TRANSITION = {
  layout: { duration: 0.22, ease: EASE_OUT_STRONG },
} as const
