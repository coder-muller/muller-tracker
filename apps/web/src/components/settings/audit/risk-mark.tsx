import type { AuditRisk } from "api/audit-shared"

import { Badge } from "@workspace/ui/components/badge"
import { cn } from "@workspace/ui/lib/utils"

import { RISK_LABELS } from "@/lib/audit/copy"

/**
 * The one place the log uses color, and only for what deserves a look: high
 * is a soft coral, medium a soft amber. Low stays a quiet grey. The words stay ink or muted.
 */
const RISK_DOT: Record<AuditRisk, string> = {
  low: "bg-muted-foreground/40",
  medium: "bg-risk-medium",
  high: "bg-risk-high",
}

export function RiskDot({
  risk,
  className,
}: {
  risk: AuditRisk
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn("size-2 shrink-0 rounded-full", RISK_DOT[risk], className)}
    />
  )
}

/** A dot and the level's name, for the opened row's details. */
export function RiskMark({
  risk,
  className,
}: {
  risk: AuditRisk
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap",
        className
      )}
    >
      <RiskDot risk={risk} />
      {RISK_LABELS[risk]}
    </span>
  )
}

/**
 * The row's risk, for what deserves a look. An outline badge (never a filled
 * block) with a dot; on a phone only the dot stays and the word is read aloud.
 */
export function RiskBadge({
  risk,
  className,
}: {
  risk: AuditRisk
  className?: string
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "gap-1.5 font-normal max-sm:border-transparent max-sm:px-0",
        risk === "high" ? "text-foreground" : "text-muted-foreground",
        className
      )}
    >
      <RiskDot risk={risk} />
      <span className="max-sm:sr-only">{RISK_LABELS[risk]}</span>
    </Badge>
  )
}
