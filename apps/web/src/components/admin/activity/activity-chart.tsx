import { useId, useLayoutEffect, useMemo, useRef, useState } from "react"

import { cn } from "@workspace/ui/lib/utils"

import type { ActivityReport } from "@/lib/admin/activity"

import {
  bucketLabel,
  bucketsOf,
  formatCompact,
  formatNumber,
  countLabel,
  METRIC_LABELS,
  isTickBoundary,
  monotone,
  niceTicks,
  tickLabel,
  type Bucket,
  type Point,
} from "./format"

const HEIGHT = 240
/** Room on the left for the value ticks, so they never cross the line. */
const GUTTER = 52
const X_AXIS = 28
/** The closest two date labels may sit. */
const MIN_TICK_GAP = 76

/** The element's content width, kept current. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width))
    })
    observer.observe(el)
    setWidth(el.clientWidth)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

const f = (v: number) => v.toFixed(1)

type Geometry = {
  buckets: Bucket[]
  seen: number
  top: number
  ticks: number[]
  /** Whether the last drawn bucket is still filling up. */
  filling: boolean
  x: (i: number) => number
  y: (v: number) => number
  dateTicks: number[]
  area: string
  previousPath: string
  solid: string
  dashed: string
  last: Point
}

/** Everything the chart draws, derived from the report and the width alone. */
function layout(report: ActivityReport, width: number): Geometry | null {
  const buckets = bucketsOf(report)
  const count = buckets.length
  const seen = buckets.filter((bucket) => bucket.count !== null).length
  if (count === 0 || seen === 0) return null

  const plotW = Math.max(0, width - GUTTER)
  const { top, ticks } = niceTicks(
    Math.max(
      ...buckets.map((bucket) => bucket.count ?? 0),
      ...report.previous.slice(0, count)
    )
  )
  const x = (i: number) =>
    GUTTER + (count === 1 ? plotW / 2 : (i / (count - 1)) * plotW)
  const y = (v: number) => HEIGHT - (v / top) * (HEIGHT - 8)

  // The line stops at now; a calendar period keeps its empty rest.
  const current = buckets
    .slice(0, seen)
    .map((bucket, i) => [x(i), y(bucket.count ?? 0)] as const)
  const before = report.previous
    .slice(0, count)
    .map((value, i) => [x(i), y(value)] as const)
  const curve = monotone(current)
  const filling = buckets[seen - 1].end > report.now
  const last = current[seen - 1]
  const beforeLast = current[seen - 2] ?? last
  const previousCurve = monotone(before)

  const dateTicks: number[] = []
  for (let i = 0; i < count; i++) {
    if (!isTickBoundary(buckets[i], report.range)) continue
    const previousTick = dateTicks.at(-1)
    if (previousTick === undefined || x(i) - x(previousTick) >= MIN_TICK_GAP) {
      dateTicks.push(i)
    }
  }

  return {
    buckets,
    seen,
    top,
    ticks,
    filling,
    x,
    y,
    dateTicks,
    area: `${curve.start}${curve.segments.join("")}L${f(last[0])},${HEIGHT}L${f(GUTTER)},${HEIGHT}Z`,
    previousPath: previousCurve.start + previousCurve.segments.join(""),
    solid:
      curve.start + curve.segments.slice(0, filling ? -1 : undefined).join(""),
    // The bucket that holds now is still filling up: dashed, not a drop.
    dashed:
      filling && curve.segments.length > 0
        ? `M${f(beforeLast[0])},${f(beforeLast[1])}${curve.segments.at(-1)}`
        : "",
    last,
  }
}

/**
 * The line chart: this period over a soft wash, the one before as a quiet
 * line. Hand-made SVG, so no chart library ships. The hovered bucket is state
 * of this component alone, so scrubbing never re-renders the panel.
 */
export function ActivityChart({
  report,
  pulse,
}: {
  report: ActivityReport
  /** Changes when the data grew: the end dot sends out one ring. */
  pulse: number
}) {
  const gradient = useId()
  const [ref, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const geometry = useMemo(() => layout(report, width), [report, width])

  if (!geometry) return null
  const { buckets, seen, ticks, filling, x, y, last } = geometry
  const lastIndex = seen - 1
  const plotW = Math.max(0, width - GUTTER)
  const count = buckets.length

  function pick(clientX: number, el: HTMLElement) {
    const px = clientX - el.getBoundingClientRect().left
    const i = Math.round((px / Math.max(plotW, 1)) * (count - 1))
    setActive(Math.min(lastIndex, Math.max(0, i)))
  }

  const shown = active === null ? null : buckets[active]
  const label = (i: number) => bucketLabel(buckets[i], report.unit)

  return (
    <figure className="m-0 flex flex-col gap-3">
      <div ref={ref} className="relative" style={{ height: HEIGHT + X_AXIS }}>
        {width > 0 ? (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={`${METRIC_LABELS[report.metric].name} ao longo do período: ${countLabel(report.metric, report.total)}, contra ${countLabel(report.metric, report.previousTotal)} no período anterior`}
            className="absolute top-0 left-0 overflow-visible text-foreground"
          >
            <defs>
              <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="currentColor" stopOpacity={0.1} />
                <stop offset="1" stopColor="currentColor" stopOpacity={0} />
              </linearGradient>
            </defs>
            {ticks.map((tick) => (
              <line
                key={tick}
                x1={GUTTER}
                x2={width}
                y1={Math.round(y(tick)) + 0.5}
                y2={Math.round(y(tick)) + 0.5}
                className={tick === 0 ? "stroke-border" : "stroke-border/60"}
              />
            ))}
            <path d={geometry.area} fill={`url(#${gradient})`} />
            <path
              d={geometry.previousPath}
              fill="none"
              strokeWidth={1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              className="stroke-muted-foreground/35"
            />
            <path
              d={geometry.solid}
              fill="none"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              className="stroke-foreground"
            />
            {geometry.dashed ? (
              <path
                d={geometry.dashed}
                fill="none"
                strokeWidth={2}
                strokeDasharray="2 4"
                strokeLinecap="round"
                className="stroke-foreground/60"
              />
            ) : null}
            {active !== null && shown ? (
              <g>
                <line
                  x1={x(active)}
                  x2={x(active)}
                  y1={0}
                  y2={HEIGHT}
                  className="stroke-foreground/20"
                />
                {report.previous[active] === undefined ? null : (
                  <circle
                    cx={x(active)}
                    cy={y(report.previous[active])}
                    r={3.5}
                    strokeWidth={1.5}
                    className="fill-card stroke-muted-foreground/60"
                  />
                )}
                <circle
                  cx={x(active)}
                  cy={y(shown.count ?? 0)}
                  r={4.5}
                  strokeWidth={2}
                  className="fill-foreground stroke-card"
                />
              </g>
            ) : null}
            {filling && pulse > 0 ? (
              <circle
                key={pulse}
                cx={last[0]}
                cy={last[1]}
                r={4}
                strokeWidth={1.5}
                className="origin-center animate-live-ring fill-none stroke-foreground [transform-box:fill-box]"
              />
            ) : null}
            <circle
              cx={last[0]}
              cy={last[1]}
              r={4}
              strokeWidth={2}
              className={cn(
                "fill-foreground stroke-card transition-opacity duration-150",
                active !== null && active !== lastIndex && "opacity-0"
              )}
            />
          </svg>
        ) : null}

        {/* Value ticks, in their own gutter; the 0 label is left out. */}
        {ticks.slice(1).map((tick) => (
          <span
            key={tick}
            aria-hidden
            className="pointer-events-none absolute left-0 -translate-y-1/2 text-right font-mono text-[10px] whitespace-nowrap text-muted-foreground tabular-nums"
            style={{ top: y(tick), width: GUTTER - 10 }}
          >
            {formatCompact(tick)}
          </span>
        ))}

        {/* Date ticks: a short mark on the baseline, the label under it. */}
        <div
          aria-hidden
          className="pointer-events-none absolute right-0 bottom-0 left-0"
          style={{ height: X_AXIS }}
        >
          {geometry.dateTicks.map((i) => (
            <span
              key={buckets[i].start}
              className="absolute top-0 flex -translate-x-1/2 flex-col items-center gap-1.5"
              style={{ left: x(i) }}
            >
              <span className="h-1 w-px bg-border" />
              <span className="font-mono text-[10px] whitespace-nowrap text-muted-foreground">
                {tickLabel(buckets[i], report.range)}
              </span>
            </span>
          ))}
        </div>

        {/* Pointer: mouse, pen and touch share it; vertical swipes still scroll. */}
        <div
          aria-hidden
          className="absolute top-0 right-0 touch-pan-y"
          style={{ left: GUTTER, height: HEIGHT }}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
          onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setActive(null)
          }}
          onPointerUp={(e) => {
            if (e.pointerType !== "mouse") setActive(null)
          }}
          onPointerCancel={() => setActive(null)}
        />

        {/* Keyboard and screen readers: a transparent slider over the plot. */}
        <input
          type="range"
          min={0}
          max={lastIndex}
          step={1}
          value={active ?? lastIndex}
          aria-label="Percorrer o gráfico"
          aria-valuetext={`${label(active ?? lastIndex)}: ${countLabel(report.metric, buckets[active ?? lastIndex].count ?? 0)}`}
          className="peer pointer-events-none absolute top-0 opacity-0"
          style={{ left: GUTTER, width: plotW, height: HEIGHT }}
          onFocus={() => setActive((i) => i ?? lastIndex)}
          onBlur={() => setActive(null)}
          onChange={(e) =>
            setActive(Math.min(lastIndex, Number(e.currentTarget.value)))
          }
          onKeyDown={(e) => {
            if (e.key === "Escape") setActive(null)
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute top-0 rounded-sm peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50"
          style={{ left: GUTTER, width: plotW, height: HEIGHT }}
        />

        {active !== null && shown ? (
          <Readout
            x={x(active)}
            width={width}
            when={label(active)}
            now={filling && active === lastIndex}
            current={shown.count ?? 0}
            before={report.previous[active]}
          />
        ) : null}
      </div>
      <div className="flex gap-5 pl-11 text-xs text-muted-foreground max-sm:pl-0">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded-full bg-foreground" aria-hidden />
          Este período
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="h-0.5 w-3 rounded-full bg-muted-foreground/40"
            aria-hidden
          />
          Período anterior
        </span>
      </div>
    </figure>
  )
}

/**
 * The readout floats above the plot at the crosshair, flipped to the side
 * with room. Values lead; each row keys its series with a short stroke.
 */
function Readout({
  x,
  width,
  when,
  now,
  current,
  before,
}: {
  x: number
  width: number
  when: string
  now: boolean
  current: number
  before: number | undefined
}) {
  const ref = useRef<HTMLDivElement>(null)
  // Positioned from its own measured width, straight on the element: no
  // second render for it to settle.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const own = el.offsetWidth
    const right = x + 12 + own <= width
    const left = right ? x + 12 : Math.max(0, x - 12 - own)
    el.style.transform = `translate3d(${left}px, 0, 0)`
  })
  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute top-2 left-0 z-10 grid min-w-44 gap-1.5 rounded-lg border bg-popover px-3 py-2 text-popover-foreground shadow-md"
    >
      <span className="text-xs whitespace-nowrap text-muted-foreground">
        {when}
        {now ? " · em andamento" : ""}
      </span>
      <span className="flex items-center gap-2 text-sm">
        <span className="h-0.5 w-2.5 rounded-full bg-foreground" aria-hidden />
        <span className="font-semibold tabular-nums">
          {formatNumber(current)}
        </span>
        <span className="text-muted-foreground">este período</span>
      </span>
      {before === undefined ? null : (
        <span className="flex items-center gap-2 text-sm">
          <span
            className="h-0.5 w-2.5 rounded-full bg-muted-foreground/50"
            aria-hidden
          />
          <span className="font-medium tabular-nums">
            {formatNumber(before)}
          </span>
          <span className="text-muted-foreground">anterior</span>
        </span>
      )}
    </div>
  )
}
