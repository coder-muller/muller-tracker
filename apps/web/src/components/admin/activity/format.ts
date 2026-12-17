import type {
  ActivityMetric,
  ActivityRange,
  ActivityUnit,
} from "api/admin-activity"

/* ---- Names ---- */

export const RANGE_LABELS: Record<
  ActivityRange,
  { name: string; short: string; previous: string }
> = {
  today: { name: "Hoje", short: "Hoje", previous: "ontem, até a mesma hora" },
  "24h": {
    name: "Últimas 24 horas",
    short: "24 h",
    previous: "às 24 h anteriores",
  },
  "7d": {
    name: "Últimos 7 dias",
    short: "7 dias",
    previous: "aos 7 dias anteriores",
  },
  "30d": {
    name: "Últimos 30 dias",
    short: "30 dias",
    previous: "aos 30 dias anteriores",
  },
  "90d": {
    name: "Últimos 90 dias",
    short: "90 dias",
    previous: "aos 90 dias anteriores",
  },
  month: {
    name: "Este mês",
    short: "Este mês",
    previous: "ao mês passado, até o mesmo dia",
  },
  "last-month": {
    name: "Mês passado",
    short: "Mês passado",
    previous: "ao mês anterior",
  },
  year: {
    name: "Este ano",
    short: "Este ano",
    previous: "ao ano passado, até a mesma semana",
  },
}

/** The ranges the control shows as segments; the rest live under "Mais". */
export const SHORTCUT_RANGES: readonly ActivityRange[] = ["24h", "7d", "30d"]

/** The "Mais" menu, grouped by a separator. */
export const MORE_RANGE_GROUPS: readonly (readonly ActivityRange[])[] = [
  ["today"],
  ["90d"],
  ["month", "last-month", "year"],
]

/**
 * What each metric is called: `name` leads a headline or a row, `one` and
 * `many` complete a count ("1 nova conta", "12 novas contas").
 */
export const METRIC_LABELS: Record<
  ActivityMetric,
  { name: string; one: string; many: string; hint: string }
> = {
  accounts: {
    name: "Novas contas",
    one: "nova conta",
    many: "novas contas",
    hint: "Contas criadas",
  },
  active: {
    name: "Pessoas ativas",
    one: "pessoa ativa",
    many: "pessoas ativas",
    hint: "Pessoas que entraram",
  },
  workspaces: {
    name: "Workspaces criados",
    one: "workspace criado",
    many: "workspaces criados",
    hint: "Workspaces novos",
  },
  invitations: {
    name: "Convites enviados",
    one: "convite enviado",
    many: "convites enviados",
    hint: "Convites para workspaces",
  },
  audit: {
    name: "Registros de auditoria",
    one: "registro",
    many: "registros",
    hint: "Ações nos workspaces",
  },
}

/* ---- Numbers and dates ---- */

const NUMBER = new Intl.NumberFormat("pt-BR")
const COMPACT = new Intl.NumberFormat("pt-BR", {
  notation: "compact",
  maximumFractionDigits: 1,
})
const PERCENT = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  maximumFractionDigits: 0,
})
const WEEKDAY_DAY = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "numeric",
  month: "short",
})
const DAY_MONTH = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "short",
})
const MONTH = new Intl.DateTimeFormat("pt-BR", { month: "short" })
const MONTH_LONG = new Intl.DateTimeFormat("pt-BR", { month: "long" })

export const formatNumber = (value: number) => NUMBER.format(value)
export const formatCompact = (value: number) =>
  value < 10_000 ? NUMBER.format(value) : COMPACT.format(value)
export const formatShare = (value: number) => PERCENT.format(value)

/** "1 nova conta", "12 novas contas". */
export function countLabel(metric: ActivityMetric, count: number) {
  const { one, many } = METRIC_LABELS[metric]
  return count === 1 ? `1 ${one}` : `${formatNumber(count)} ${many}`
}

export type Bucket = {
  start: number
  end: number
  /** `null` while the bucket has not started. */
  count: number | null
}

/** The report's parallel arrays as buckets; each ends where the next starts. */
export function bucketsOf(report: {
  starts: readonly number[]
  end: number
  counts: readonly (number | null)[]
}): Bucket[] {
  return report.starts.map((start, i) => ({
    start,
    end: report.starts[i + 1] ?? report.end,
    count: report.counts[i] ?? null,
  }))
}

/** "ter., 9 de dez. · 14h–15h", the day alone, or "3–9 de mar." for a week. */
export function bucketLabel(bucket: Bucket, unit: ActivityUnit) {
  const start = new Date(bucket.start)
  if (unit === "week") {
    const last = new Date(bucket.end - 1)
    return start.getMonth() === last.getMonth()
      ? `${start.getDate()}–${DAY_MONTH.format(last)}`
      : `${DAY_MONTH.format(start)} – ${DAY_MONTH.format(last)}`
  }
  const day = WEEKDAY_DAY.format(start)
  if (unit === "day") return day
  const to = new Date(bucket.end).getHours()
  return `${day} · ${start.getHours()}h–${to === 0 ? 24 : to}h`
}

/** Whether the date axis may put a label on this bucket. */
export function isTickBoundary(bucket: Bucket, range: ActivityRange) {
  const d = new Date(bucket.start)
  switch (range) {
    case "today":
    case "24h":
      return d.getHours() % 6 === 0
    case "7d":
      return d.getHours() === 0
    case "30d":
      return d.getDay() === 1
    case "90d":
      return d.getDate() === 1 || d.getDate() === 15
    case "month":
    case "last-month":
      return [1, 8, 15, 22, 29].includes(d.getDate())
    default:
      // "year": the week that holds the 1st of a month.
      return (
        d.getDate() === 1 ||
        new Date(bucket.end - 1).getMonth() !== d.getMonth()
      )
  }
}

export function tickLabel(bucket: Bucket, range: ActivityRange) {
  const d = new Date(bucket.start)
  if (range === "today" || range === "24h") return `${d.getHours()}h`
  if (range === "year") {
    const month = d.getDate() === 1 ? d : new Date(bucket.end - 1)
    return MONTH.format(month).replace(".", "")
  }
  return DAY_MONTH.format(d)
}

/** The dates a period covers, up to now: "2–9 de dez.", "dezembro", "2026". */
export function rangeDates(
  range: ActivityRange,
  startsAt: number,
  end: number,
  now: number
) {
  const first = new Date(startsAt)
  const last = new Date(Math.min(end, now + 1) - 1)
  switch (range) {
    case "today":
      return DAY_MONTH.format(first)
    case "24h":
      return `desde ${first.getHours()}h de ontem`
    case "month":
    case "last-month":
      return MONTH_LONG.format(first)
    case "year":
      return String(first.getFullYear())
    default:
      return first.getMonth() === last.getMonth()
        ? `${first.getDate()}–${DAY_MONTH.format(last)}`
        : `${DAY_MONTH.format(first)} – ${DAY_MONTH.format(last)}`
  }
}

/** Change against the period before (up to the same point), or null. */
export function deltaOf(current: number, previous: number) {
  if (previous === 0) return null
  return (current - previous) / previous
}

/* ---- Chart geometry ---- */

/** Whole-number ticks for a max: 0, step, 2·step, … with 3 or 4 lines. */
export function niceTicks(max: number) {
  if (max <= 0) return { top: 4, ticks: [0, 2, 4] }
  const raw = max / 3
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(
    1,
    [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow
  )
  const top = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v)
  return { top, ticks }
}

const fixed = (v: number) => v.toFixed(1)

export type Point = readonly [number, number]

/**
 * A monotone cubic through the points (Fritsch–Carlson): smooth, but it
 * never overshoots, so the curve never dips below zero or invents a peak.
 * Returned per segment, so the last one can be drawn differently.
 */
export function monotone(points: readonly Point[]) {
  const n = points.length
  if (n === 0) return { start: "", segments: [] as string[] }
  const start = `M${fixed(points[0][0])},${fixed(points[0][1])}`
  if (n < 3) {
    return {
      start,
      segments: points.slice(1).map(([px, py]) => `L${fixed(px)},${fixed(py)}`),
    }
  }
  const dx: number[] = []
  const slope: number[] = []
  for (let i = 0; i < n - 1; i++) {
    dx.push(points[i + 1][0] - points[i][0])
    slope.push((points[i + 1][1] - points[i][1]) / dx[i])
  }
  const tangents: number[] = [slope[0]]
  for (let i = 1; i < n - 1; i++) {
    const a = slope[i - 1]
    const b = slope[i]
    tangents.push(
      a * b <= 0
        ? 0
        : (3 * (dx[i - 1] + dx[i])) /
            ((2 * dx[i] + dx[i - 1]) / a + (dx[i] + 2 * dx[i - 1]) / b)
    )
  }
  tangents.push(slope[n - 2])
  const segments: string[] = []
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i]
    const [x1, y1] = points[i + 1]
    const h = dx[i] / 3
    segments.push(
      `C${fixed(x0 + h)},${fixed(y0 + tangents[i] * h)},${fixed(x1 - h)},${fixed(y1 - tangents[i + 1] * h)},${fixed(x1)},${fixed(y1)}`
    )
  }
  return { start, segments }
}
