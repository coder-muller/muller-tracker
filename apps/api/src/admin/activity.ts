import { sql, type SQL } from "drizzle-orm"

import { getDb } from "../db"
import {
  activityWindow,
  ACTIVITY_METRICS,
  type ActivityMetric,
  type ActivityRange,
  type ActivityUnit,
} from "./activity-range"

/**
 * How much the platform did over a period, counted and nothing else: no
 * workspace, person, e-mail or audit detail ever leaves here. One metric is
 * drawn bucket by bucket; every metric carries its period total, so the page
 * can offer them side by side.
 */
export type ActivityReport = {
  range: ActivityRange
  metric: ActivityMetric
  unit: ActivityUnit
  /** Bucket starts (ms); a bucket ends where the next starts, the last at `end`. */
  starts: number[]
  end: number
  /** The chosen metric per bucket; `null` for a bucket that has not started yet. */
  counts: (number | null)[]
  /** The period before, bucket by bucket (a month may be a day shorter). */
  previous: number[]
  total: number
  /** The period before, up to the same point of it. */
  previousTotal: number
  /** Every metric's total, and the period before's up to the same point. */
  metrics: { metric: ActivityMetric; total: number; previousTotal: number }[]
  now: number
}

/** Answers this young are served again: a burst of refetches costs one query. */
const CACHE_MS = 2_000
const CACHE_LIMIT = 32

type Entry = { at: number; report: Promise<ActivityReport> }

// On globalThis so `bun --hot` keeps one cache.
const globalRef = globalThis as typeof globalThis & {
  adminActivityCache?: Map<string, Entry>
}

function cache() {
  globalRef.adminActivityCache ??= new Map()
  return globalRef.adminActivityCache
}

const iso = (ms: number) => new Date(ms).toISOString()

/** A JSON list of instants as an ordered `timestamptz[]`, built in SQL. */
const instants = (values: number[]) =>
  sql`(select array_agg(v::timestamptz order by i) from jsonb_array_elements_text(${JSON.stringify(values.map(iso))}::jsonb) with ordinality as t(v, i))`

/**
 * Where each metric comes from: its table, the instant it happened (as a
 * `timestamptz`; better-auth's tables keep UTC `timestamp`s) and what a row
 * counts as: itself, or the distinct person behind it. Constants, never input.
 */
const SOURCES: Record<ActivityMetric, { table: SQL; at: SQL; counted: SQL }> = {
  accounts: {
    table: sql`users`,
    at: sql`created_at at time zone 'UTC'`,
    counted: sql`*`,
  },
  // A new session is a sign-in; a person signing in ten times counts once.
  // Sessions end with sign-out, a ban and expiry, so this is the people whose
  // sign-in is still on record.
  active: {
    table: sql`sessions`,
    at: sql`created_at at time zone 'UTC'`,
    counted: sql`distinct user_id`,
  },
  workspaces: {
    table: sql`workspaces`,
    at: sql`created_at at time zone 'UTC'`,
    counted: sql`*`,
  },
  invitations: {
    table: sql`invitations`,
    at: sql`created_at at time zone 'UTC'`,
    counted: sql`*`,
  },
  audit: {
    table: sql`audit_log`,
    at: sql`created_at`,
    counted: sql`*`,
  },
}

async function query(
  range: ActivityRange,
  metric: ActivityMetric,
  timeZone: string,
  now: number
): Promise<ActivityReport> {
  const db = getDb()
  const window = activityWindow(range, now, timeZone)
  const start = window.starts[0]
  const previousStart = window.previousStarts[0]
  // The same point of the period before: as far into it as now is into this
  // one, never past its end (February is shorter than March), and all of it
  // once this period is over (Mês passado against the whole month before).
  const previousCutoff =
    now >= window.end
      ? start
      : Math.min(start, previousStart + Math.max(0, now - start))
  // Contiguous: the period before ends where this one starts.
  const bounds = [...window.previousStarts, ...window.starts, window.end]

  const chosen = SOURCES[metric]
  const summaries = ACTIVITY_METRICS.map((name) => {
    const { table, at, counted } = SOURCES[name]
    return sql`
      select ${name}::text as metric,
        count(${counted}) filter (where ${at} >= ${iso(start)}::timestamptz)::int as total,
        count(${counted}) filter (where ${at} < ${iso(previousCutoff)}::timestamptz)::int as previous_total
      from ${table}
      where ${at} >= ${iso(previousStart)}::timestamptz
        and ${at} < ${iso(window.end)}::timestamptz
    `
  })

  const [bucketRows, summaryRows] = await Promise.all([
    db.execute(sql`
      select width_bucket(${chosen.at}, ${instants(bounds)}) as bucket,
        count(${chosen.counted})::int as n
      from ${chosen.table}
      where ${chosen.at} >= ${iso(previousStart)}::timestamptz
        and ${chosen.at} < ${iso(window.end)}::timestamptz
      group by 1
    `),
    db.execute(sql.join(summaries, sql` union all `)),
  ])

  const previousCount = window.previousStarts.length
  const previous = Array.from({ length: previousCount }, () => 0)
  const counts: (number | null)[] = window.starts.map((bucketStart) =>
    bucketStart > now ? null : 0
  )
  for (const row of bucketRows) {
    // width_bucket is 1-based; 0 and bounds.length are outside every bucket.
    const index = Number(row.bucket) - 1
    const n = Number(row.n)
    if (index < 0) continue
    if (index < previousCount) previous[index] = n
    else if (index - previousCount < counts.length) {
      counts[index - previousCount] = n
    }
  }

  const byMetric = new Map<string, { total: number; previousTotal: number }>()
  for (const row of summaryRows) {
    byMetric.set(String(row.metric), {
      total: Number(row.total ?? 0),
      previousTotal: Number(row.previous_total ?? 0),
    })
  }
  const metrics = ACTIVITY_METRICS.map((name) => ({
    metric: name,
    total: byMetric.get(name)?.total ?? 0,
    previousTotal: byMetric.get(name)?.previousTotal ?? 0,
  }))
  const selected = metrics.find((row) => row.metric === metric)

  return {
    range,
    metric,
    unit: window.unit,
    starts: window.starts,
    end: window.end,
    counts,
    previous,
    total: selected?.total ?? 0,
    previousTotal: selected?.previousTotal ?? 0,
    metrics,
    now,
  }
}

/**
 * The report for a period and metric in a time zone. Each admin tab
 * refetches when the stream says something happened, so identical requests
 * within 2 s share one answer (and one in-flight query); a failed query is
 * never kept.
 */
export function loadActivity(
  range: ActivityRange,
  metric: ActivityMetric,
  timeZone: string,
  now = Date.now()
): Promise<ActivityReport> {
  const entries = cache()
  const key = `${range}|${metric}|${timeZone}`
  const hit = entries.get(key)
  if (hit && now - hit.at < CACHE_MS) return hit.report

  const report = query(range, metric, timeZone, now)
  entries.delete(key)
  entries.set(key, { at: now, report })
  report.catch(() => {
    if (entries.get(key)?.report === report) entries.delete(key)
  })
  // Oldest first in a Map: trim from the front.
  while (entries.size > CACHE_LIMIT) {
    const oldest = entries.keys().next().value
    if (oldest === undefined) break
    entries.delete(oldest)
  }
  return report
}
