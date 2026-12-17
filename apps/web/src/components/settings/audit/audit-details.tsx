import type { ReactNode } from "react"
import type { WireAuditEntry } from "api/audit-shared"

import { AuditData } from "@/components/settings/audit/audit-data"
import { RiskMark } from "@/components/settings/audit/risk-mark"
import {
  describeChanges,
  describeFacts,
  describeParties,
  formatStamp,
  type ChangeView,
} from "@/lib/audit/copy"

/** What it was: struck through and quiet, never gone from the page. */
function Before({ children }: { children: ReactNode }) {
  return (
    <del className="text-muted-foreground line-through decoration-muted-foreground/40">
      {children}
    </del>
  )
}

function After({ children }: { children: ReactNode }) {
  return <ins className="text-foreground no-underline">{children}</ins>
}

/** One term and its value; the same two columns for changes and facts. */
function Term({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.25rem_minmax(0,1fr)] gap-x-3">
      <dt className="min-w-0 [overflow-wrap:anywhere] text-muted-foreground">
        {label}
      </dt>
      <dd className="m-0 min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

function ChangeTerm({ change }: { change: ChangeView }) {
  if (change.kind === "note") {
    return <Term label={change.label}>{change.text}</Term>
  }

  if (change.kind === "swap") {
    return (
      <Term label={change.label}>
        <Before>{change.from}</Before>
        <span aria-hidden className="mx-1.5 text-muted-foreground">
          →
        </span>
        <span className="sr-only"> para </span>
        <After>{change.to}</After>
      </Term>
    )
  }

  return (
    <Term label={change.label}>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {change.added.map((item, index) => (
          // Two links to one service read alike: the position tells them apart.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={`+${index}`}>
            <span aria-hidden className="mr-1.5 text-muted-foreground">
              +
            </span>
            <span className="sr-only">Adicionou </span>
            <After>{item}</After>
          </li>
        ))}
        {change.removed.map((item, index) => (
          // oxlint-disable-next-line react/no-array-index-key
          <li key={`-${index}`}>
            <span aria-hidden className="mr-1.5 text-muted-foreground">
              −
            </span>
            <span className="sr-only">Removeu </span>
            <Before>{item}</Before>
          </li>
        ))}
      </ul>
    </Term>
  )
}

/**
 * An opened row: each change as "Campo · antes → depois", then the facts that
 * do not fit a sentence (who and what in full, when to the second, the code,
 * the risk). A quiet inset under the sentence, past the avatar.
 */
export function EntryDetails({ entry }: { entry: WireAuditEntry }) {
  const changes = describeChanges(entry.details)
  const facts = [...describeParties(entry), ...describeFacts(entry)]

  return (
    <div className="pr-4 pb-3 pl-[62px] sm:pr-5 sm:pl-[66px]">
      <div className="flex flex-col gap-3 rounded-lg bg-muted/30 px-3.5 py-3 text-[13px] leading-5">
        {changes.length > 0 ? (
          <>
            <dl className="m-0 flex flex-col gap-1.5">
              {changes.map((change, index) => (
                // Changes never reorder, and two can read alike (two lines of one name).
                // oxlint-disable-next-line react/no-array-index-key
                <ChangeTerm key={index} change={change} />
              ))}
            </dl>
            <hr className="m-0 border-t border-border/60" />
          </>
        ) : null}
        <dl className="m-0 flex flex-col gap-1.5">
          {facts.map((fact, index) => (
            // oxlint-disable-next-line react/no-array-index-key
            <Term key={`${index}-${fact.label}`} label={fact.label}>
              {fact.value}
            </Term>
          ))}
          <Term label="Quando">{formatStamp(new Date(entry.at))}</Term>
          <Term label="Código">
            <code className="font-mono text-xs">{entry.action}</code>
          </Term>
          <Term label="Risco">
            <RiskMark risk={entry.risk} />
          </Term>
        </dl>
        {entry.hasData ? (
          <>
            <hr className="m-0 border-t border-border/60" />
            <AuditData entryId={entry.id} />
          </>
        ) : null}
      </div>
    </div>
  )
}
