import { useId, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { animate, useReducedMotion } from "motion/react"
import type { AnimationPlaybackControls } from "motion/react"

import { cn } from "@workspace/ui/lib/utils"

import { EASE_OUT_STRONG } from "@/lib/motion"

export type SegmentOption<Value extends string> = {
  value: Value
  /** What the segment shows. */
  label: ReactNode
  /** The full name for assistive tech when `label` is short ("Sem" → "Semana"). */
  name?: string
  disabled?: boolean
  /**
   * Only there while it is the chosen one (a custom period next to Dia /
   * Semana / Mês). It must be the last option; it grows in from nothing as
   * the pill travels to it, and shrinks away as the pill leaves it.
   */
  transient?: boolean
}

/** The segment's appearance and the pill's move are one gesture: same clock. */
const ENTER_SECONDS = 0.2
/** Leaving is the same gesture backwards, a little shorter. */
const LEAVE_SECONDS = 0.16
/** Reduced motion: no travel or growth, the label just fades. */
const REDUCED_FADE_IN_MS = 120
const REDUCED_FADE_OUT_MS = 100

/**
 * The label of the radio that is checked right now; when `value` matches no
 * option, the first segment (so the pill is never left at zero width).
 */
function checkedLabel(fieldset: HTMLElement) {
  return (
    fieldset
      .querySelector("input:checked")
      ?.closest<HTMLLabelElement>("label") ??
    fieldset.querySelector("label") ??
    undefined
  )
}

/** Every segment's look and feel, so the transient one matches the rest. */
const SEGMENT_LABEL =
  "relative z-10 flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-[color,scale] duration-150 ease-[var(--ease-out-strong)] select-none hover:text-foreground active:scale-[0.97] has-[:checked]:text-primary-foreground has-[:checked]:hover:text-primary-foreground has-[:disabled]:pointer-events-none has-[:disabled]:opacity-50 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 [&_svg]:size-3.5 [&_svg]:shrink-0"

/**
 * Puts the pill on a label. Animated, it only writes the new `transform` and
 * the pill's own CSS transition (compositor, interruptible by the browser)
 * does the glide; otherwise the transition is switched off for this one write
 * (the forced reflow makes the browser see it as a jump, not a change).
 */
function place(pill: HTMLElement, label: HTMLElement, animated: boolean) {
  if (!animated) pill.style.transition = "none"
  pill.style.width = `${label.offsetWidth}px`
  pill.style.transform = `translateX(${label.offsetLeft}px)`
  if (!animated) {
    pill.getBoundingClientRect()
    pill.style.transition = ""
  }
}

/**
 * `count` equal columns and, while the transient one is in, a last one that
 * is `progress` of a normal share: at rest (progress 1) it is a plain
 * `repeat(count + 1, minmax(0, 1fr))`, so every segment is the same width.
 */
function setTracks(
  fieldset: HTMLElement,
  count: number,
  progress: number,
  withGhost: boolean
) {
  const tracks = `repeat(${count}, minmax(0, 1fr))`
  // While the ghost label is in the DOM it always keeps its own track (a
  // zero-width one at rest): left without, it would fall into an implicit
  // auto column for a frame and squeeze the others.
  fieldset.style.gridTemplateColumns = withGhost
    ? `${tracks} minmax(0, ${progress}fr)`
    : tracks
}

/**
 * One bordered group of segments with a single ink pill under the chosen
 * one. The pill is one element that glides from where it is to the chosen
 * label, so a quick back-and-forth retargets from the middle of the move.
 *
 * The pill is placed by MEASURING the chosen label (not by `index * 100%`),
 * so it lands exactly whatever the labels' widths: the container query
 * swapping "Semana" for "Sem", the sidebar opening, a font arriving, a
 * segment growing in. A ResizeObserver keeps it there between moves.
 *
 * Between equal columns the pill's move is a plain CSS transition on
 * `transform` (200ms, the house ease-out): compositor-only, retargeted by the
 * browser. Only a `transient` option, which grows or shrinks a column, runs
 * a JS loop: that column's width and the pill's travel are driven by ONE
 * progress value (200ms in, 160ms out), and every frame the pill is re-aimed
 * at the label's live box so it can never drift off the segment while the
 * columns slide under it. The loop starts from the pill's computed position,
 * so it takes over a CSS transition mid-flight without a jump. The first
 * paint never animates; with prefers-reduced-motion the column appears at
 * once and only its label fades (120ms in, 100ms out).
 *
 * It is a set of native radios: the browser gives it the tab stop (the chosen
 * one), the arrow keys and the announcement. The inputs are visually hidden;
 * their labels are the segments.
 */
export function SegmentedControl<Value extends string>({
  value,
  options,
  onChange,
  "aria-label": ariaLabel,
  className,
  itemClassName,
}: {
  value: Value
  options: readonly SegmentOption<Value>[]
  onChange: (value: Value) => void
  "aria-label": string
  className?: string
  itemClassName?: string
}) {
  const name = useId()
  const reduce = useReducedMotion() ?? false
  const fieldsetRef = useRef<HTMLFieldSetElement>(null)
  const pillRef = useRef<HTMLSpanElement>(null)
  const ghostLabelRef = useRef<HTMLLabelElement>(null)
  const ghostSizeRef = useRef<HTMLSpanElement>(null)
  /** What is on screen right now: the extra column's share (0..1) and the pill. */
  const drawn = useRef({ ghost: 0, ready: false })
  const running = useRef<AnimationPlaybackControls | null>(null)

  const base = options.filter((option) => !option.transient)
  const transient = options.find((option) => option.transient)
  const hasTransient = transient !== undefined

  // The column stays in the DOM while it leaves (so it can shrink away), and
  // keeps the last option it showed to draw itself with. Options are rebuilt
  // every render, so "changed" means a different value or name, not identity.
  const [mounted, setMounted] = useState(hasTransient)
  const [lastTransient, setLastTransient] = useState(transient)
  if (hasTransient && !mounted) setMounted(true)
  if (
    transient &&
    (lastTransient?.value !== transient.value ||
      lastTransient.name !== transient.name)
  ) {
    setLastTransient(transient)
  }
  const ghost = transient ?? (mounted ? lastTransient : undefined)
  // A count change ("5 dias" → "3 dias") re-measures the column, no re-entrance.
  const ghostKey = ghost?.name ?? ghost?.value

  useLayoutEffect(() => {
    const fieldset = fieldsetRef.current
    const pill = pillRef.current
    const ghostLabel = ghostLabelRef.current
    if (!fieldset || !pill) return undefined
    const label = checkedLabel(fieldset)
    if (!label) return undefined

    const to = hasTransient ? 1 : 0
    const from = drawn.current.ghost
    const { ready } = drawn.current
    running.current?.stop()
    running.current = null

    /** The column's share and its label's opacity, without any animation. */
    const snapColumn = (share: number) => {
      drawn.current.ghost = share
      setTracks(fieldset, base.length, share, ghostLabel !== null)
      if (ghostLabel) {
        ghostLabel.style.transition = "none"
        ghostLabel.style.opacity = String(share)
      }
    }

    // First paint, or the column is where it should be (a plain move between
    // equal columns, or a new count in the same column): no loop at all.
    if (!ready || from === to) {
      snapColumn(to)
      place(pill, label, ready && !reduce)
      drawn.current.ready = true
      return undefined
    }

    if (reduce) {
      // No travel, no growth: the column and the pill are just there, and the
      // label alone fades.
      place(pill, label, false)
      if (hasTransient) {
        snapColumn(1)
        if (ghostLabel) {
          ghostLabel.style.opacity = "0"
          ghostLabel.getBoundingClientRect()
          ghostLabel.style.transition = `opacity ${REDUCED_FADE_IN_MS}ms var(--ease-out-strong)`
          ghostLabel.style.opacity = "1"
        }
        return undefined
      }
      if (ghostLabel) {
        ghostLabel.style.transition = `opacity ${REDUCED_FADE_OUT_MS}ms var(--ease-out-strong)`
        ghostLabel.style.opacity = "0"
      }
      const timer = window.setTimeout(() => {
        drawn.current.ghost = 0
        setTracks(fieldset, base.length, 0, true)
        const now = checkedLabel(fieldset)
        if (now) place(pill, now, false)
        setMounted(false)
      }, REDUCED_FADE_OUT_MS)
      return () => window.clearTimeout(timer)
    }

    // The column grows or shrinks: one loop for the column, its label and the
    // pill. It starts from where the pill is drawn right now (a CSS
    // transition may be mid-flight) and switches that transition off.
    const computed = getComputedStyle(pill)
    const startX = new DOMMatrixReadOnly(computed.transform).m41
    const startW = Number.parseFloat(computed.width) || 0
    pill.style.transition = "none"
    pill.style.width = `${startW}px`
    pill.style.transform = `translateX(${startX}px)`
    if (ghostLabel) ghostLabel.style.transition = "none"

    /** One frame of the gesture: the column's share, its label, the pill. */
    const frame = (progress: number) => {
      const share = from + (to - from) * progress
      drawn.current.ghost = share
      setTracks(fieldset, base.length, share, true)
      if (ghostLabel) ghostLabel.style.opacity = String(share)
      // Measured after the column moved: the label's box is where it is NOW.
      const end = checkedLabel(fieldset)
      if (!end) return
      const x = startX + (end.offsetLeft - startX) * progress
      const w = startW + (end.offsetWidth - startW) * progress
      pill.style.width = `${w}px`
      pill.style.transform = `translateX(${x}px)`
    }

    frame(0)
    running.current = animate(0, 1, {
      duration: hasTransient ? ENTER_SECONDS : LEAVE_SECONDS,
      ease: EASE_OUT_STRONG,
      onUpdate: frame,
      onComplete: () => {
        running.current = null
        pill.style.transition = ""
        if (!hasTransient) {
          drawn.current.ghost = 0
          setTracks(fieldset, base.length, 0, true)
          setMounted(false)
        }
      },
    })
    return () => {
      running.current?.stop()
      running.current = null
    }
    // `ghostKey` only re-runs the move when the period's length changes.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [value, hasTransient, ghostKey, reduce, base.length])

  // The ghost's track goes in the same commit its label unmounts.
  const hasGhost = ghost !== undefined
  useLayoutEffect(() => {
    const fieldset = fieldsetRef.current
    if (fieldset && !hasGhost) setTracks(fieldset, base.length, 0, false)
  }, [hasGhost, base.length])

  // Between moves: keep the pill (and the column's width) on the real boxes
  // when anything resizes them: a container query, a font, a label's text.
  useLayoutEffect(() => {
    const fieldset = fieldsetRef.current
    const pill = pillRef.current
    if (!fieldset || !pill) return undefined

    const sync = () => {
      if (running.current) return
      if (hasTransient && ghostSizeRef.current && ghostLabelRef.current) {
        drawn.current.ghost = 1
        setTracks(fieldset, base.length, 1, true)
      }
      const label = checkedLabel(fieldset)
      if (label) place(pill, label, false)
    }

    const observer = new ResizeObserver(sync)
    observer.observe(fieldset)
    for (const label of fieldset.querySelectorAll("label")) {
      observer.observe(label)
    }
    if (ghostSizeRef.current) observer.observe(ghostSizeRef.current)
    return () => observer.disconnect()
    // The observed boxes come and go with these, so the observer is rebuilt.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [hasTransient, mounted, base.length])

  return (
    <fieldset
      ref={fieldsetRef}
      className={cn(
        "relative m-0 grid min-w-0 shrink-0 items-stretch rounded-lg border bg-muted/60 p-0.5",
        className
      )}
    >
      <legend className="sr-only">{ariaLabel}</legend>
      <span
        ref={pillRef}
        aria-hidden
        className="pointer-events-none absolute inset-y-0.5 left-0 w-0 rounded-md bg-primary shadow-xs transition-transform duration-200 ease-[var(--ease-out-strong)] motion-reduce:transition-none"
      />
      {base.map((option) => (
        <label key={option.value} className={cn(SEGMENT_LABEL, itemClassName)}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            disabled={option.disabled}
            aria-label={option.name}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          {option.label}
        </label>
      ))}
      {ghost ? (
        // Its track grows from 0 to the label's own width. The padding lives
        // on the inner span (which keeps its natural size, and is what gets
        // measured) so the clipped label really can be 0 wide.
        <label
          ref={ghostLabelRef}
          inert={!hasTransient}
          className={cn(SEGMENT_LABEL, itemClassName, "overflow-hidden px-0")}
          style={{ opacity: 0 }}
        >
          <input
            type="radio"
            name={name}
            value={ghost.value}
            checked={ghost.value === value}
            aria-label={ghost.name}
            onChange={() => onChange(ghost.value)}
            className="sr-only"
          />
          <span
            ref={ghostSizeRef}
            className="flex shrink-0 items-center justify-center gap-1.5 px-2.5"
          >
            {ghost.label}
          </span>
        </label>
      ) : null}
    </fieldset>
  )
}
