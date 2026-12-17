import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { WireAuditEntry } from "api/audit-shared"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { AuditRow } from "@/components/settings/audit/audit-row"
import { trackArrivals, type Arrivals } from "@/lib/audit/arrivals"
import { groupAuditByDay } from "@/lib/audit/copy"
import { formatCount } from "@/lib/format"

const NO_ARRIVALS: ReadonlySet<string> = new Set()

/** Start loading the next page this far before the end of the list. */
const LOOKAHEAD = "0px 0px 480px 0px"

/**
 * Calls `onNear` when the sentinel comes within a screen or so of the
 * viewport. The observer is rebuilt each time `enabled` flips, so a page
 * that lands with the sentinel still in view asks for the next one.
 */
function useNearEnd(enabled: boolean, onNear: () => void) {
  const sentinel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const node = sentinel.current
    if (!enabled || !node) return undefined

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) onNear()
      },
      { rootMargin: LOOKAHEAD }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [enabled, onNear])

  return sentinel
}

/**
 * The log, grouped by day, each day a section like the ones on Membros: a
 * quiet heading with its count, then one card of rows. Rows open
 * independently. While a new filter loads the old list stays and dims (the
 * page says so with `dimmed`); a refetch that brings newer rows lets them
 * grow in at the top. Older pages come from a "Carregar mais" button, which
 * also happens by itself near the end, but never while another request is in
 * flight (it would cancel it).
 */
export function AuditList({
  entries,
  filterKey,
  ready,
  dimmed,
  viewerId,
  now,
  hasNextPage,
  fetching,
  fetchingMore,
  loadMoreFailed,
  onLoadMore,
}: {
  entries: readonly WireAuditEntry[]
  /** Identifies the filters (and the workspace) the entries answer to. */
  filterKey: string
  /** The entries are the answer to `filterKey`, not a list kept from before. */
  ready: boolean
  dimmed: boolean
  viewerId: string | null
  now: Date
  hasNextPage: boolean
  /** Any request is in flight: a refetch, a filter's first page, a next page. */
  fetching: boolean
  fetchingMore: boolean
  loadMoreFailed: boolean
  onLoadMore: () => void
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  const [arrivals, setArrivals] = useState<Arrivals | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const moreFocused = useRef(false)

  if (ready) {
    const next = trackArrivals(
      arrivals,
      filterKey,
      entries.map((entry) => entry.id)
    )
    if (next !== arrivals) setArrivals(next)
  }
  const fresh = arrivals?.key === filterKey ? arrivals.fresh : NO_ARRIVALS

  const days = useMemo(() => groupAuditByDay(entries, now), [entries, now])

  const toggle = useCallback((id: string) => {
    setOpen((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])

  const canLoadMore = hasNextPage && ready && !fetching
  const loadMore = useCallback(() => {
    if (canLoadMore) onLoadMore()
  }, [canLoadMore, onLoadMore])
  const sentinel = useNearEnd(canLoadMore && !loadMoreFailed, loadMore)

  // "Carregar mais" leaves with the last page: focus goes to the last row, so
  // a keyboard user carries on from where the list now ends.
  useLayoutEffect(() => {
    if (hasNextPage || !moreFocused.current) return
    moreFocused.current = false
    const rows = listRef.current?.querySelectorAll<HTMLElement>(
      "button[aria-expanded]"
    )
    rows?.item(rows.length - 1)?.focus({ preventScroll: true })
  }, [hasNextPage])

  return (
    <div className="flex flex-col gap-6">
      <div
        ref={listRef}
        aria-busy={dimmed}
        className={cn(
          "flex flex-col gap-8 transition-opacity duration-150 ease-out-strong",
          dimmed && "opacity-55"
        )}
      >
        {days.map((day) => {
          const headingId = `audit-day-${day.key}`
          return (
            <section
              key={day.key}
              aria-labelledby={headingId}
              className="flex flex-col gap-2.5"
            >
              <h2
                id={headingId}
                className="px-0.5 text-sm leading-5 font-medium"
              >
                {day.label}{" "}
                <span className="ml-1 font-mono text-xs font-normal text-muted-foreground tabular-nums">
                  {formatCount(day.entries.length)}
                </span>
              </h2>
              <ul className="m-0 list-none divide-y overflow-hidden rounded-xl border bg-card p-0 text-card-foreground">
                {day.entries.map((entry) => (
                  <AuditRow
                    key={entry.id}
                    entry={entry}
                    viewerId={viewerId}
                    open={open.has(entry.id)}
                    fresh={fresh.has(entry.id)}
                    onToggle={toggle}
                  />
                ))}
              </ul>
            </section>
          )
        })}
      </div>

      {hasNextPage ? (
        <div className="flex flex-col items-center gap-2">
          <div ref={sentinel} aria-hidden className="h-px w-full" />
          {/* aria-disabled, not disabled: a button that disables itself under
              the keyboard drops focus. */}
          <Button
            type="button"
            variant="outline"
            aria-disabled={fetching}
            onFocus={() => {
              moreFocused.current = true
            }}
            onBlur={(event) => {
              // Focus that went somewhere (relatedTarget) is not lost; a
              // blur from the button being removed has nowhere to go.
              if (event.relatedTarget) moreFocused.current = false
            }}
            onClick={loadMore}
            className={cn(
              "min-w-36 max-md:h-11",
              fetching && "cursor-default opacity-60"
            )}
          >
            {loadMoreFailed
              ? "Tentar de novo"
              : fetchingMore
                ? "Carregando…"
                : "Carregar mais"}
          </Button>
          {/* Below the button: the error arrives without moving it. */}
          {loadMoreFailed ? (
            <p role="alert" className="text-sm text-muted-foreground">
              Não foi possível carregar mais registros.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
