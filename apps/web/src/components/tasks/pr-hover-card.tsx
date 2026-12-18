import {
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from "react"
import type { PrState, PrStatus } from "api/github-shared"

import {
  PreviewCard,
  PreviewCardContent,
  PreviewCardTrigger,
} from "@workspace/ui/components/preview-card"
import { cn } from "@workspace/ui/lib/utils"

import { CheckGlyph, PrGlyph } from "@/components/tasks/pr-glyphs"
import {
  canAcceptHead,
  ReviewedButton,
  type ReviewTarget,
} from "@/components/tasks/reviewed-button"
import {
  blockerText,
  checkDetail,
  checkTone,
  leadBlocker,
} from "@/lib/github/review"

/** First card after a pause waits this long; one right after another opens at once. */
const OPEN_DELAY_MS = 300
const WARM_MS = 400

let warm = false
let warmTimer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function setWarm(next: boolean) {
  if (warm === next) return
  warm = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Closing a card keeps the next one instant for a moment (the toolbar feel). */
function cooled() {
  clearTimeout(warmTimer)
  setWarm(true)
  warmTimer = setTimeout(() => setWarm(false), WARM_MS)
}

function warmed() {
  clearTimeout(warmTimer)
  setWarm(true)
}

function useOpenDelay() {
  const isWarm = useSyncExternalStore(
    subscribe,
    () => warm,
    () => false
  )
  return isWarm ? 0 : OPEN_DELAY_MS
}

const STATE_LABEL: Record<PrState, string> = {
  open: "Aberto",
  draft: "Rascunho",
  merged: "Mergeado",
  closed: "Fechado",
}

const STATE_INK: Record<PrState, string> = {
  open: "text-[color-mix(in_oklch,var(--pr-open)_78%,var(--foreground))]",
  merged: "text-[color-mix(in_oklch,var(--pr-merged)_78%,var(--foreground))]",
  closed: "text-[color-mix(in_oklch,var(--pr-closed)_78%,var(--foreground))]",
  draft: "text-muted-foreground",
}

/** What the card says: title, state, branches, size, every check and why the merge waits. */
function PrCardBody({
  status,
  review,
}: {
  status: PrStatus
  review?: ReviewTarget | undefined
}) {
  const blocker = leadBlocker(status.blockers)
  const finished = status.state === "merged" || status.state === "closed"
  return (
    <div className="flex flex-col text-[13px]">
      <div className="flex items-start gap-2 leading-snug font-medium">
        <PrGlyph state={status.state} className="mt-0.5" />
        <span className="min-w-0 text-pretty [overflow-wrap:anywhere]">
          {status.title}
        </span>
      </div>
      <div className="mt-1.5 ml-[22px] flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
        <span className={cn("font-medium", STATE_INK[status.state])}>
          {STATE_LABEL[status.state]}
        </span>
        <span className="min-w-0 font-mono text-[11.5px] [overflow-wrap:anywhere]">
          {status.headRef} → {status.baseRef}
        </span>
        <span className="font-mono text-[11.5px] tabular-nums">
          <span className="text-check-pass">+{status.additions}</span>{" "}
          <span className="text-check-fail">−{status.deletions}</span>
        </span>
      </div>
      {!finished && status.checks.length > 0 ? (
        <ul className="mt-3 flex flex-col border-t pt-2.5">
          {status.checks.map((check) => (
            <li
              key={check.name}
              className="flex h-[26px] items-center gap-2 text-[12.5px]"
            >
              <CheckGlyph tone={checkTone(check.state)} />
              <span className="min-w-0 truncate">{check.name}</span>
              <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground/80 tabular-nums">
                {checkDetail(check)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {blocker && !finished ? (
        <p className="mt-2.5 rounded-lg bg-muted px-2.5 py-2 text-[12.5px] text-pretty">
          {blockerText(blocker)}
        </p>
      ) : null}
      {review && blocker?.code === "head_moved" && canAcceptHead(status) ? (
        <ReviewedButton
          target={review}
          status={status}
          className="mt-2 self-start"
        />
      ) : null}
    </div>
  )
}

/**
 * The card that opens from a PR on hover or focus, with its trigger as a
 * child (`PrCardTrigger`). It reads from the status already in the query
 * cache, so it opens with no wait for the network.
 */
export function PrHoverCard({
  status,
  open,
  onOpenChange,
  contentId,
  review,
  children,
}: {
  /** Where "Já revisei as mudanças" applies: only a task waiting for review or merge. */
  review?: ReviewTarget | undefined
  status: PrStatus
  /** The card's DOM id, for what points at it (`aria-describedby`). */
  contentId?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: ReactNode
}) {
  return (
    <PreviewCard
      {...(open === undefined ? {} : { open })}
      onOpenChange={(next) => {
        if (next) warmed()
        else cooled()
        onOpenChange?.(next)
      }}
    >
      {children}
      <PreviewCardContent
        id={contentId}
        className="w-[340px] max-w-[calc(100vw-16px)]"
      >
        <PrCardBody status={status} review={review} />
      </PreviewCardContent>
    </PreviewCard>
  )
}

/** The element that opens the card: an `<a>` (the chip) or any element passed as `render`. */
export function PrCardTrigger(
  props: ComponentProps<typeof PreviewCardTrigger>
) {
  const delay = useOpenDelay()
  return <PreviewCardTrigger delay={delay} closeDelay={120} {...props} />
}
