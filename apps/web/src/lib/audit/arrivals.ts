/**
 * Which rows of the log arrived while it was on screen (a live entry), as
 * opposed to rows that were there when it loaded or that "load more" added
 * at the bottom. Only the first kind animates in.
 *
 * `known` is every id seen under this set of filters; `fresh` is the ones
 * that appeared above the rows already known. A change of filters starts over
 * and nothing in the new list is fresh.
 */
export type Arrivals = {
  key: string
  known: ReadonlySet<string>
  fresh: ReadonlySet<string>
}

/**
 * More rows than this landing at once (a reconnect, a long-idle tab) are a
 * catch-up, not arrivals: animating the height of that many rows in one frame
 * is layout work on all of them, so they simply appear.
 */
const MAX_ANIMATED_ARRIVALS = 3

/** The next state for the newest-first `ids` of the list under `key`. */
export function trackArrivals(
  previous: Arrivals | null,
  key: string,
  ids: readonly string[]
): Arrivals {
  if (previous === null || previous.key !== key) {
    return { key, known: new Set(ids), fresh: new Set() }
  }

  const unknown = ids.filter((id) => !previous.known.has(id))
  if (unknown.length === 0) return previous

  // New rows below the first one already known came from "load more" (or a
  // page that was refetched deeper): they are not arrivals.
  const firstKnown = ids.findIndex((id) => previous.known.has(id))
  const above = (firstKnown === -1 ? ids : ids.slice(0, firstKnown)).filter(
    (id) => !previous.known.has(id)
  )

  return {
    key,
    known: new Set([...previous.known, ...unknown]),
    fresh:
      above.length > MAX_ANIMATED_ARRIVALS
        ? previous.fresh
        : new Set([...previous.fresh, ...above]),
  }
}
