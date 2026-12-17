import { useId } from "react"
import type { ActivityMetric } from "api/admin-activity"

import { cn } from "@workspace/ui/lib/utils"

import type { ActivityReport } from "@/lib/admin/activity"

import {
  countLabel,
  deltaOf,
  formatCompact,
  formatNumber,
  formatShare,
  METRIC_LABELS,
} from "./format"

/**
 * One row per metric with its total for the period, a thin bar against the
 * largest, and the change against the period before. A row is also how the
 * chart's metric is chosen: the one drawn is marked, the others are buttons.
 */
export function MetricBreakdown({
  report,
  onSelect,
}: {
  report: ActivityReport
  onSelect: (metric: ActivityMetric) => void
}) {
  const headingId = useId()
  const max = Math.max(1, ...report.metrics.map((row) => row.total))
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2.5">
      <h3 id={headingId} className="px-0.5 text-sm font-medium">
        Por métrica
      </h3>
      <ul className="divide-y rounded-xl border bg-card">
        {report.metrics.map((row) => {
          const chosen = row.metric === report.metric
          const delta = deltaOf(row.total, row.previousTotal)
          return (
            <li key={row.metric}>
              <button
                type="button"
                aria-pressed={chosen}
                aria-label={`${METRIC_LABELS[row.metric].name}: ${countLabel(row.metric, row.total)}`}
                onClick={() => onSelect(row.metric)}
                className={cn(
                  "grid w-full cursor-pointer grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-x-6 px-4 py-3 text-left transition-colors duration-150 outline-none first:rounded-t-xl last:rounded-b-xl hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:min-h-11 max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-y-2 sm:px-5",
                  chosen && "bg-muted/60"
                )}
              >
                <span className="flex min-w-0 flex-col">
                  <span
                    className={cn("truncate text-sm", chosen && "font-medium")}
                  >
                    {METRIC_LABELS[row.metric].name}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {METRIC_LABELS[row.metric].hint}
                  </span>
                </span>
                <span
                  aria-hidden
                  className="h-1.5 overflow-hidden rounded-full bg-muted max-sm:order-last max-sm:col-span-2"
                >
                  <span
                    className="block h-full origin-left rounded-full bg-foreground/80 transition-transform duration-300 ease-[var(--ease-out-strong)] motion-reduce:transition-none"
                    style={{ transform: `scaleX(${row.total / max})` }}
                  />
                </span>
                <span className="flex items-baseline justify-end gap-3 text-right">
                  <span
                    className="font-mono text-xs tabular-nums"
                    title={formatNumber(row.total)}
                  >
                    {formatCompact(row.total)}
                  </span>
                  <span
                    className="w-12 font-mono text-xs text-muted-foreground tabular-nums"
                    title="Em relação ao período anterior"
                  >
                    {delta === null
                      ? "—"
                      : `${delta > 0 ? "↑" : delta < 0 ? "↓" : "="} ${formatShare(Math.abs(delta))}`}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
