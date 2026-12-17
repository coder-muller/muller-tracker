import { useEffect, useId, useRef, type ComponentProps } from "react"

/**
 * The Müller Tracker mark, "Recorte": a solid card (the task) cut on the
 * diagonal by a line that stops two thirds of the way across. It is the
 * sibling of the Calendar's "Agora" (a circle cut by the now line): same
 * solid shape, same masked cut, same partial length.
 *
 * It takes the colour of the text around it, so it never reads as a second
 * accent beside the wordmark. The cut is a mask, so it stays a true gap
 * whatever sits behind the mark.
 *
 * Motion, "Esteira": the cut slides out across the card while the next one
 * slides in from the opposite corner and stops exactly where the first one
 * was. One task leaves, the next arrives. The last frame equals the first, so
 * a sweep always runs to the end and resets invisibly; it never jumps back.
 *
 * - `interactive`: for the mark inside a button or link. When the closest
 *   `group/button` ancestor (or the parent) is entered by a fine pointer, one
 *   sweep runs (560ms). Entering again while it runs does nothing. Drawn
 *   small there, the cut is thickened so it still reads at 18px.
 * - `loading`: the sweep loops (hold, then sweep; 1.6s a cycle), for "an agent
 *   is working on it". Pair it with visible text; under reduced motion the
 *   mark stays still and the text carries the state.
 */

const SWEEP = 42 // user units across the card, past both corners
const EASE_IN_OUT = "cubic-bezier(0.77, 0, 0.175, 1)"

function runSweep(
  current: SVGRectElement,
  next: SVGRectElement,
  loop: boolean
): Animation[] {
  const timing: KeyframeAnimationOptions = loop
    ? { duration: 1600, iterations: Infinity }
    : { duration: 560, easing: EASE_IN_OUT }
  const frames = (from: string, to: string): Keyframe[] =>
    loop
      ? [
          { transform: from, offset: 0 },
          { transform: from, offset: 0.4, easing: EASE_IN_OUT },
          { transform: to, offset: 1 },
        ]
      : [{ transform: from }, { transform: to }]

  return [
    current.animate(
      frames("translateY(0px)", `translateY(${-SWEEP}px)`),
      timing
    ),
    next.animate(frames(`translateY(${SWEEP}px)`, "translateY(0px)"), timing),
  ]
}

export function LogoMark({
  title,
  interactive = false,
  loading = false,
  ...props
}: ComponentProps<"svg"> & {
  title?: string
  interactive?: boolean
  loading?: boolean
}) {
  const id = useId()
  const svgRef = useRef<SVGSVGElement>(null)
  const currentRef = useRef<SVGRectElement>(null)
  const nextRef = useRef<SVGRectElement>(null)

  useEffect(() => {
    const svg = svgRef.current
    const current = currentRef.current
    const next = nextRef.current
    if (!svg || !current || !next) return undefined

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)")

    if (loading) {
      if (reduce.matches) return undefined
      const animations = runSweep(current, next, true)
      return () => animations.forEach((a) => a.cancel())
    }

    if (!interactive) return undefined
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)")
    const trigger =
      svg.closest<HTMLElement>(".group\\/button") ?? svg.parentElement
    if (!trigger) return undefined

    const onEnter = () => {
      if (!finePointer.matches || reduce.matches) return
      if (current.getAnimations().some((a) => a.playState === "running")) return
      runSweep(current, next, false)
    }
    trigger.addEventListener("pointerenter", onEnter)
    return () => trigger.removeEventListener("pointerenter", onEnter)
  }, [interactive, loading])

  const cut = interactive
    ? { y: 32, height: 8, rx: 4 }
    : { y: 33.25, height: 5.5, rx: 2.75 }

  return (
    <svg
      ref={svgRef}
      viewBox="6 6 52 52"
      fill="currentColor"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      <mask
        id={id}
        maskUnits="userSpaceOnUse"
        x="6"
        y="6"
        width="52"
        height="52"
      >
        <rect x="6" y="6" width="52" height="52" fill="#fff" />
        {/* The cuts are drawn horizontal and turned, so they move across their own width. */}
        <g transform="rotate(-45 32 32)">
          <rect ref={currentRef} x="-18" width="60" fill="#000" {...cut} />
          {/* The next cut waits just past the bottom-right corner. */}
          <rect
            ref={nextRef}
            x="-18"
            width="60"
            fill="#000"
            transform={`translate(0 ${SWEEP})`}
            {...cut}
          />
        </g>
      </mask>
      <rect x="6" y="6" width="52" height="52" rx="15" mask={`url(#${id})`} />
    </svg>
  )
}
