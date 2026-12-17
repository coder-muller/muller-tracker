import { memo, useId, useState } from "react"
import { IconUser } from "@tabler/icons-react"
import { AnimatePresence, m, useReducedMotion } from "motion/react"
import type { WireAuditEntry } from "api/audit-shared"

import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"

import { AgentAvatar } from "@/components/agents/agent-avatar"
import { EntryDetails } from "@/components/settings/audit/audit-details"
import { RiskBadge } from "@/components/settings/audit/risk-mark"
import { MemberAvatar } from "@/components/workspaces/member-avatar"
import { DOMAIN_LABELS, describeAudit, sentenceText } from "@/lib/audit/copy"
import { formatTime } from "@/lib/dates"
import { EASE_OUT_STRONG } from "@/lib/motion"

/** The details open at this pace: the height, then the words. */
const OPEN_SECONDS = 0.2
/** Closing is the user's decision already made: it leaves faster than it came. */
const CLOSE_SECONDS = 0.14
/** A row that arrives live takes a touch longer: it makes room for itself. */
const ARRIVE_SECONDS = 0.22

function ActorFace({ actor }: { actor: WireAuditEntry["actor"] }) {
  if (actor?.agent) {
    return (
      <AgentAvatar name={actor.name} avatar={actor.agent.avatar} size={32} />
    )
  }
  if (actor) return <MemberAvatar name={actor.name} image={actor.image} />
  return (
    <Avatar>
      <AvatarFallback aria-hidden>
        <IconUser className="size-4" />
      </AvatarFallback>
    </Avatar>
  )
}

/**
 * One line of the log, and the way into its details. The row is a button
 * (aria-expanded), as tall as a member's: the person's avatar, the sentence,
 * a quiet second line (the kind of record and the code),
 * and on the trailing side the risk, only when it deserves a look, and the
 * time. Several rows can be open at once. Only a row that arrives live, above
 * what is on screen, animates in (height and opacity).
 */
export const AuditRow = memo(function AuditRow({
  entry,
  viewerId,
  open,
  fresh,
  onToggle,
}: {
  entry: WireAuditEntry
  viewerId: string | null
  open: boolean
  /** Arrived after the list was already on screen. */
  fresh: boolean
  /** Stable across renders, so a toggle re-renders one row. */
  onToggle: (id: string) => void
}) {
  const panelId = useId()
  const reduce = useReducedMotion() ?? false
  // The arriving row clips while its height grows; once it has settled the
  // clip goes, or it would cut the focus ring.
  const [settled, setSettled] = useState(!fresh)

  const sentence = describeAudit(entry, viewerId)
  const at = new Date(entry.at)
  const kind = entry.domain ? DOMAIN_LABELS[entry.domain] : null

  return (
    <m.li
      initial={
        fresh ? (reduce ? { opacity: 0 } : { height: 0, opacity: 0 }) : false
      }
      animate={reduce ? { opacity: 1 } : { height: "auto", opacity: 1 }}
      transition={{
        duration: reduce ? 0.12 : ARRIVE_SECONDS,
        ease: EASE_OUT_STRONG,
      }}
      onAnimationComplete={() => setSettled(true)}
      style={settled ? undefined : { overflow: "hidden" }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => onToggle(entry.id)}
        className="flex min-h-16 w-full touch-manipulation items-center gap-3.5 bg-card px-4 py-3 text-left outline-none select-none hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset active:bg-muted/70 sm:px-5"
      >
        <span className="flex shrink-0">
          <ActorFace actor={entry.actor} />
        </span>

        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className="truncate text-sm leading-5"
            title={sentenceText(sentence)}
          >
            <span className="font-medium">{sentence.actor}</span>{" "}
            {sentence.verb}
            {sentence.target ? (
              <>
                {" "}
                <span className="font-medium">{sentence.target}</span>
              </>
            ) : null}
          </span>
          <span className="flex min-w-0 items-center gap-2 text-sm leading-5 text-muted-foreground">
            {kind ? <span className="min-w-0 truncate">{kind}</span> : null}
            {/* The code never truncates (every known one fits in 24ch); an
                unknown, longer one is capped. A phone's line is for the
                context: the code is in the details. */}
            <span
              className="max-w-[24ch] shrink-0 truncate rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] leading-none whitespace-nowrap max-sm:hidden"
              title={entry.action}
            >
              {entry.action}
            </span>
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-3">
          {entry.risk === "low" ? null : <RiskBadge risk={entry.risk} />}
          <time
            dateTime={entry.at}
            className="font-mono text-xs text-muted-foreground tabular-nums"
          >
            {formatTime(at)}
          </time>
        </span>
      </button>

      <AnimatePresence initial={false}>
        {open ? (
          <m.div
            key="details"
            id={panelId}
            initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { height: "auto", opacity: 1 }}
            exit={
              reduce
                ? { opacity: 0, transition: { duration: 0.08 } }
                : {
                    height: 0,
                    opacity: 0,
                    transition: {
                      duration: CLOSE_SECONDS,
                      ease: EASE_OUT_STRONG,
                    },
                  }
            }
            transition={{
              duration: reduce ? 0.1 : OPEN_SECONDS,
              ease: EASE_OUT_STRONG,
            }}
            className="overflow-hidden bg-card"
          >
            <EntryDetails entry={entry} />
          </m.div>
        ) : null}
      </AnimatePresence>
    </m.li>
  )
})
