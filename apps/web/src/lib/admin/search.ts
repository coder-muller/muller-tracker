import {
  DEFAULT_ACTIVITY_METRIC,
  DEFAULT_ACTIVITY_RANGE,
  isActivityMetric,
  isActivityRange,
  type ActivityMetric,
  type ActivityRange,
} from "api/admin-activity"

/**
 * The admin page's state, kept in the URL so a tab and a period survive a
 * reload and can be shared. No `tab` is Contas; the default period and
 * metric are never written, so the plain /admin?tab=activity link stays short.
 */
export type AdminSearch = {
  tab?: "activity" | "github"
  range?: ActivityRange
  metric?: ActivityMetric
}

/**
 * Turns whatever the URL held into valid state. Anything invalid (a typo, a
 * retired period, an old link) is dropped silently: the page never shows an
 * error for a bad link, it opens on the defaults.
 */
export function parseAdminSearch(raw: Record<string, unknown>): AdminSearch {
  const range =
    isActivityRange(raw.range) && raw.range !== DEFAULT_ACTIVITY_RANGE
      ? raw.range
      : undefined

  const metric =
    isActivityMetric(raw.metric) && raw.metric !== DEFAULT_ACTIVITY_METRIC
      ? raw.metric
      : undefined

  return {
    ...(raw.tab === "activity" || raw.tab === "github" ? { tab: raw.tab } : {}),
    ...(range ? { range } : {}),
    ...(metric ? { metric } : {}),
  }
}
