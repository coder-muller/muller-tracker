/**
 * The periods of the admin activity chart, shared by the API and the web
 * (`api/admin-activity`). Pure: no database, no env. Every boundary is
 * computed in the admin's time zone, so "today" and "this month" start at
 * their midnight, and a day stays whole across daylight saving.
 */

export const ACTIVITY_RANGES = [
  "today",
  "24h",
  "7d",
  "30d",
  "90d",
  "month",
  "last-month",
  "year",
] as const

export type ActivityRange = (typeof ACTIVITY_RANGES)[number]

/** The range the page opens with; it never appears in the URL. */
export const DEFAULT_ACTIVITY_RANGE: ActivityRange = "7d"

export function isActivityRange(value: unknown): value is ActivityRange {
  return ACTIVITY_RANGES.some((range) => range === value)
}

export type ActivityUnit = "hour" | "6h" | "day" | "week"

/**
 * What the activity page counts, one line chart per metric:
 * - `accounts`: new accounts (users created).
 * - `active`: people who signed in (distinct users with a new session).
 * - `workspaces`: workspaces created.
 * - `invitations`: invitations sent.
 * - `audit`: entries in the workspaces' audit logs.
 */
export const ACTIVITY_METRICS = [
  "accounts",
  "active",
  "workspaces",
  "invitations",
  "audit",
] as const

export type ActivityMetric = (typeof ACTIVITY_METRICS)[number]

/** The metric the page opens with; it never appears in the URL. */
export const DEFAULT_ACTIVITY_METRIC: ActivityMetric = "accounts"

export function isActivityMetric(value: unknown): value is ActivityMetric {
  return ACTIVITY_METRICS.some((metric) => metric === value)
}

export type ActivityWindow = {
  unit: ActivityUnit
  /** Bucket starts (ms); each bucket ends where the next starts, the last at `end`. */
  starts: number[]
  end: number
  /** The period before, bucket by bucket; it ends where this one starts. */
  previousStarts: number[]
}

const HOUR = 60 * 60 * 1000
const TIME_ZONE_PATTERN = /^[A-Za-z0-9_+\-/]{1,64}$/

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatterFor(timeZone: string) {
  let formatter = formatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      calendar: "gregory",
      numberingSystem: "latn",
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
    formatters.set(timeZone, formatter)
  }
  return formatter
}

/**
 * The canonical name of an IANA zone this runtime knows
 * ("america/sao_paulo" → "America/Sao_Paulo"), or null. Callers key caches by
 * the canonical name, so spelling variants cannot multiply them.
 */
export function canonicalTimeZone(value: unknown): string | null {
  if (typeof value !== "string" || !TIME_ZONE_PATTERN.test(value)) {
    return null
  }
  try {
    const canonical = new Intl.DateTimeFormat("en-US", {
      timeZone: value,
    }).resolvedOptions().timeZone
    formatterFor(canonical)
    return canonical
  } catch {
    return null
  }
}

type Parts = { y: number; m: number; d: number; h: number }

function partsIn(ms: number, timeZone: string) {
  const values: Record<string, number> = {}
  for (const part of formatterFor(timeZone).formatToParts(ms)) {
    if (part.type !== "literal") values[part.type] = Number(part.value)
  }
  return {
    y: values.year ?? 1970,
    m: (values.month ?? 1) - 1,
    d: values.day ?? 1,
    h: values.hour ?? 0,
    min: values.minute ?? 0,
    s: values.second ?? 0,
  }
}

/** How far the zone's wall clock is ahead of UTC at that instant. */
function offsetAt(ms: number, timeZone: string) {
  const p = partsIn(ms, timeZone)
  return Date.UTC(p.y, p.m, p.d, p.h, p.min, p.s) - Math.floor(ms / 1000) * 1000
}

const DAY = 24 * HOUR

/** Whether the zone's wall clock at `instant` reads exactly `wall` (UTC fields). */
function readsAs(instant: number, wall: number, timeZone: string) {
  const p = partsIn(instant, timeZone)
  return Date.UTC(p.y, p.m, p.d, p.h, p.min) === wall
}

/**
 * The instant the zone's wall clock reads that date and hour. Out-of-range
 * fields roll over like `Date.UTC` (day 0 is the last day of the month
 * before). A wall time that happens twice (clocks going back) is its first
 * occurrence; one skipped by daylight saving lands just after the gap, so a
 * day whose midnight is skipped starts at 01:00 of that same day.
 */
export function zonedTime(
  timeZone: string,
  y: number,
  m: number,
  d: number,
  h = 0
) {
  const wall = Date.UTC(y, m, d, h)
  // A day either side of the wall time is clear of any transition at it.
  const withBefore = wall - offsetAt(wall - DAY, timeZone)
  if (readsAs(withBefore, wall, timeZone)) return withBefore
  const withAfter = wall - offsetAt(wall + DAY, timeZone)
  if (readsAs(withAfter, wall, timeZone)) return withAfter
  return withBefore
}

function steps(from: number, size: number, count: number) {
  return Array.from({ length: count }, (_, i) => from + i * size)
}

/** Midnight of each day from `first` (inclusive) to `last` (exclusive). */
function days(timeZone: string, first: Parts, count: number) {
  return Array.from({ length: count }, (_, i) =>
    zonedTime(timeZone, first.y, first.m, first.d + i)
  )
}

/** Day starts from the 1st of a month up to the 1st of the next. */
function monthDays(timeZone: string, y: number, m: number) {
  const length = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return days(timeZone, { y, m, d: 1, h: 0 }, length)
}

/** Week starts from Jan 1st, every 7 days; the last week is cut at Dec 31st. */
function yearWeeks(timeZone: string, y: number) {
  const end = zonedTime(timeZone, y + 1, 0, 1)
  const starts: number[] = []
  for (let i = 0; ; i++) {
    const start = zonedTime(timeZone, y, 0, 1 + i * 7)
    if (start >= end) break
    starts.push(start)
  }
  return starts
}

/**
 * The buckets a period is drawn with. Rolling periods end with the bucket
 * that holds now; calendar periods span the whole day, month or year, so
 * the chart shows how much of it is left.
 */
export function activityWindow(
  range: ActivityRange,
  now: number,
  timeZone: string
): ActivityWindow {
  const n = partsIn(now, timeZone)
  const today = { y: n.y, m: n.m, d: n.d, h: 0 }

  switch (range) {
    case "today": {
      const start = zonedTime(timeZone, n.y, n.m, n.d)
      const end = zonedTime(timeZone, n.y, n.m, n.d + 1)
      const yesterday = zonedTime(timeZone, n.y, n.m, n.d - 1)
      return {
        unit: "hour",
        starts: steps(start, HOUR, Math.round((end - start) / HOUR)),
        end,
        previousStarts: steps(
          yesterday,
          HOUR,
          Math.round((start - yesterday) / HOUR)
        ),
      }
    }
    case "24h":
    case "7d": {
      const size = range === "24h" ? HOUR : 6 * HOUR
      const count = range === "24h" ? 24 : 28
      const hour = range === "24h" ? n.h + 1 : Math.floor(n.h / 6) * 6 + 6
      const end = zonedTime(timeZone, n.y, n.m, n.d, hour)
      const start = end - count * size
      return {
        unit: range === "24h" ? "hour" : "6h",
        starts: steps(start, size, count),
        end,
        previousStarts: steps(start - count * size, size, count),
      }
    }
    case "30d":
    case "90d": {
      const count = range === "30d" ? 30 : 90
      const first = { ...today, d: today.d - count + 1 }
      return {
        unit: "day",
        starts: days(timeZone, first, count),
        end: zonedTime(timeZone, n.y, n.m, n.d + 1),
        previousStarts: days(timeZone, { ...first, d: first.d - count }, count),
      }
    }
    case "month":
    case "last-month": {
      const month = range === "month" ? n.m : n.m - 1
      return {
        unit: "day",
        starts: monthDays(timeZone, n.y, month),
        end: zonedTime(timeZone, n.y, month + 1, 1),
        previousStarts: monthDays(timeZone, n.y, month - 1),
      }
    }
    default:
      // "year"
      return {
        unit: "week",
        starts: yearWeeks(timeZone, n.y),
        end: zonedTime(timeZone, n.y + 1, 0, 1),
        previousStarts: yearWeeks(timeZone, n.y - 1),
      }
  }
}
