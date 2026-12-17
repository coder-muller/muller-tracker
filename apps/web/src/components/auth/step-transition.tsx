import { useEffect, useRef, useState, type ReactNode, type Ref } from "react"
import {
  AnimatePresence,
  m,
  useIsPresent,
  useReducedMotion,
  type Variants,
} from "motion/react"

import { EASE_OUT_STRONG } from "@/lib/motion"

const ENTER_DISTANCE = 12
const ENTER_DURATION = 0.18
const EXIT_DURATION = 0.14

export type StepDirection = 1 | -1

type Custom = { direction: number; reduce: boolean; distance: number }

const variants: Variants = {
  enter: ({ direction, reduce, distance }: Custom) => ({
    opacity: 0,
    x: reduce ? 0 : direction * distance,
  }),
  center: {
    opacity: 1,
    x: 0,
    transition: { duration: ENTER_DURATION, ease: EASE_OUT_STRONG },
  },
  // Shorter than the entrance, and it goes the way the user is heading.
  exit: ({ direction, reduce, distance }: Custom) => ({
    opacity: 0,
    x: reduce ? 0 : -direction * distance,
    pointerEvents: "none" as const,
    transition: { duration: EXIT_DURATION, ease: EASE_OUT_STRONG },
  }),
}

function Pane({
  custom,
  children,
  ref,
}: {
  custom: Custom
  children: ReactNode
  // AnimatePresence (popLayout) injects a ref to measure and pop the element.
  ref?: Ref<HTMLDivElement>
}) {
  // The leaving pane must not be reachable by keyboard or screen reader.
  const isPresent = useIsPresent()

  return (
    <m.div
      ref={ref}
      custom={custom}
      variants={variants}
      initial="enter"
      animate="center"
      exit="exit"
      inert={!isPresent}
    >
      {children}
    </m.div>
  )
}

/**
 * Swaps `children` as one object when `stepKey` changes: the old pane leaves
 * (taken out of layout at once, so nothing waits for it) while the new one
 * arrives, forward from the right and back from the left. `distance={0}`
 * makes it a plain crossfade. Needs a `LazyMotion` above it.
 */
export function StepTransition({
  stepKey,
  direction = 1,
  distance = ENTER_DISTANCE,
  children,
}: {
  stepKey: string
  direction?: StepDirection
  distance?: number
  children: ReactNode
}) {
  const reduce = useReducedMotion() ?? false
  const custom: Custom = { direction, reduce, distance }

  // `custom` goes to both: an exiting child reads the direction it left with.
  return (
    <AnimatePresence mode="popLayout" initial={false} custom={custom}>
      <Pane key={stepKey} custom={custom}>
        {children}
      </Pane>
    </AnimatePresence>
  )
}

/**
 * A box whose height follows its content in the same 180ms and easing as the
 * panes inside it. The leaving pane is out of flow, so what is measured is
 * always the new height. The 12px bleed (padding in, margin out) keeps focus
 * rings from being clipped by the overflow.
 */
export function AnimatedHeight({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion() ?? false
  const contentRef = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number | null>(null)

  useEffect(() => {
    const element = contentRef.current
    if (!element) return undefined

    const observer = new ResizeObserver(([entry]) => {
      setHeight(entry?.borderBoxSize[0]?.blockSize ?? element.offsetHeight)
    })
    observer.observe(element)

    return () => observer.disconnect()
  }, [])

  return (
    <m.div
      className="-m-3 overflow-clip"
      initial={false}
      animate={height === null ? undefined : { height }}
      transition={{
        duration: reduce ? 0 : ENTER_DURATION,
        ease: EASE_OUT_STRONG,
      }}
    >
      <div ref={contentRef} className="relative p-3">
        {children}
      </div>
    </m.div>
  )
}
