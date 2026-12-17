import type { ActivityMetric, ActivityRange } from "api/admin-activity"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import {
  useAdminActivity,
  useAdminActivityStream,
  useTotalPulse,
  type ActivityReport,
  type StreamState,
} from "@/lib/admin/activity"

import { ActivityChart } from "./activity-chart"
import {
  deltaOf,
  formatCompact,
  formatNumber,
  formatShare,
  METRIC_LABELS,
  RANGE_LABELS,
  rangeDates,
} from "./format"
import { MetricBreakdown } from "./metric-breakdown"
import { RangePicker } from "./range-picker"

/**
 * The activity tab: the period and the live state on one line, then one card
 * with the headline number and the line chart of the chosen metric, then the
 * metrics side by side (a row picks which one is drawn). While a new period
 * loads the old one stays, dimmed; nothing jumps.
 */
export function ActivityPanel({
  range,
  metric,
  onRangeChange,
  onMetricChange,
}: {
  range: ActivityRange
  metric: ActivityMetric
  onRangeChange: (range: ActivityRange) => void
  onMetricChange: (metric: ActivityMetric) => void
}) {
  const query = useAdminActivity(range, metric)
  const report = query.data
  // A period that already ended (Mês passado) cannot change: no stream.
  const open = report !== undefined && report.end > report.now
  const { state } = useAdminActivityStream(open)
  const pulse = useTotalPulse(report)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <RangePicker value={range} onChange={onRangeChange} />
        {report ? (
          <LiveIndicator state={state} pulse={pulse} open={open} />
        ) : (
          <span className="h-9" aria-hidden />
        )}
      </div>

      {report ? (
        <div
          aria-busy={query.isPlaceholderData || undefined}
          className={cn(
            "flex flex-col gap-6 transition-opacity duration-150",
            query.isPlaceholderData && "opacity-60"
          )}
        >
          <section className="flex flex-col gap-6 rounded-xl border bg-card px-4 pt-5 pb-4 sm:px-6 sm:pt-6">
            <Headline report={report} />
            {report.total === 0 ? (
              <EmptyActivity report={report} />
            ) : (
              <ActivityChart report={report} pulse={pulse} />
            )}
          </section>
          <MetricBreakdown report={report} onSelect={onMetricChange} />
        </div>
      ) : query.isError ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-xl border bg-card px-5 py-6"
        >
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium">
              Não foi possível carregar a atividade
            </p>
            <p className="text-sm text-muted-foreground">
              Verifique sua conexão e tente de novo.
            </p>
          </div>
          <Button
            variant="outline"
            className="max-md:h-11"
            onClick={() => void query.refetch()}
          >
            Tentar de novo
          </Button>
        </div>
      ) : (
        <output aria-busy className="flex flex-col gap-6">
          <span className="sr-only">Carregando atividade</span>
          <span className="block h-[420px] animate-pulse rounded-xl bg-muted/60" />
          <span className="block h-64 animate-pulse rounded-xl bg-muted/60" />
        </output>
      )}
    </div>
  )
}

function Headline({ report }: { report: ActivityReport }) {
  const delta = deltaOf(report.total, report.previousTotal)
  const flat = delta !== null && Math.abs(delta) < 0.005
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-[13px] text-muted-foreground">
          {METRIC_LABELS[report.metric].name} ·{" "}
          {rangeDates(
            report.range,
            report.starts[0] ?? report.now,
            report.end,
            report.now
          )}
        </span>
        <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span
            title={formatNumber(report.total)}
            className="font-display text-[44px] leading-none font-semibold tracking-tight tabular-nums sm:text-5xl"
          >
            {formatCompact(report.total)}
          </span>
          {delta === null ? null : (
            <span
              className="text-[13px] whitespace-nowrap text-muted-foreground"
              title={`Comparado ${RANGE_LABELS[report.range].previous}`}
            >
              <span className="font-medium text-foreground tabular-nums">
                {flat ? "=" : delta > 0 ? "↑" : "↓"}{" "}
                {formatShare(Math.abs(delta))}
              </span>{" "}
              vs. anterior
            </span>
          )}
        </span>
      </div>
    </div>
  )
}

/**
 * "Ao vivo": a still dot that sends out one ring each time a refetch lands
 * with a higher total, so the dot moves only when something happened. A
 * closed period cannot change, so it says so instead.
 */
function LiveIndicator({
  state,
  pulse,
  open,
}: {
  state: StreamState
  pulse: number
  open: boolean
}) {
  if (!open) {
    return (
      <span className="inline-flex h-9 items-center text-xs text-muted-foreground">
        Período encerrado
      </span>
    )
  }
  return (
    <output className="inline-flex h-9 items-center gap-2 text-xs text-muted-foreground">
      <span className="relative grid size-2 place-items-center" aria-hidden>
        <span
          className={cn(
            "size-2 rounded-full",
            state === "live" ? "bg-foreground" : "bg-muted-foreground/40"
          )}
        />
        {state === "live" && pulse > 0 ? (
          <span
            key={pulse}
            className="absolute inset-0 animate-live-ring rounded-full border border-foreground"
          />
        ) : null}
      </span>
      {state === "live" ? "Ao vivo" : "Reconectando…"}
    </output>
  )
}

function EmptyActivity({ report }: { report: ActivityReport }) {
  return (
    <output className="flex min-h-56 flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-5 py-10 text-center">
      <span className="text-sm font-medium">
        {METRIC_LABELS[report.metric].name}: nada ainda
      </span>
      <span className="text-sm text-pretty text-muted-foreground">
        Nenhum registro neste período ({RANGE_LABELS[report.range].short}).
      </span>
    </output>
  )
}
