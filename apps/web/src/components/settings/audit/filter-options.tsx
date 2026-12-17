import type { ReactNode } from "react"
import { AUDIT_DOMAINS, type AuditAgent } from "api/audit-shared"

import { AgentAvatar } from "@/components/agents/agent-avatar"
import { RiskDot } from "@/components/settings/audit/risk-mark"
import { MemberAvatar } from "@/components/workspaces/member-avatar"
import { DOMAIN_LABELS, RISK_LABELS } from "@/lib/audit/copy"
import { AGENT_ACTOR_PREFIX } from "@/lib/audit/fetch"
import type { AuditSearch } from "@/lib/audit/search"
import type { WorkspaceMember } from "@/lib/workspaces/types"

/** The value for "no filter": a select item or a radio needs a string. */
export const ANY = "any"

export type Option = { value: string; label: string; leading?: ReactNode }

export function riskOptions(): Option[] {
  return [
    { value: ANY, label: "Todos os riscos" },
    {
      value: "medium",
      label: `${RISK_LABELS.medium} e alto`,
      leading: <RiskDot risk="medium" className="mx-0.5" />,
    },
    {
      value: "high",
      label: "Só alto",
      leading: <RiskDot risk="high" className="mx-0.5" />,
    },
  ]
}

export function domainOptions(): Option[] {
  return [
    { value: ANY, label: "Todos os tipos" },
    ...AUDIT_DOMAINS.map((domain) => ({
      value: domain,
      label: DOMAIN_LABELS[domain],
    })),
  ]
}

export function personOptions(
  members: readonly WorkspaceMember[],
  agents: readonly AuditAgent[] = []
): Option[] {
  return [
    { value: ANY, label: "Qualquer pessoa" },
    ...members.map((member) => ({
      value: member.userId,
      label: member.isMe ? `${member.name} (você)` : member.name,
      leading: (
        <MemberAvatar
          name={member.name}
          image={member.image}
          size="sm"
          className="size-5 text-[9px]"
        />
      ),
    })),
    ...agents.map((agent) => ({
      value: `${AGENT_ACTOR_PREFIX}${agent.keyId}`,
      label: agent.name,
      leading: <AgentAvatar name={agent.name} avatar={agent.avatar} />,
    })),
  ]
}

/** How many filters are set, for the phone's "Filtros" badge. */
export function countFilters(search: AuditSearch): number {
  return (
    (search.risk === undefined ? 0 : 1) +
    (search.domain === undefined ? 0 : 1) +
    (search.actor === undefined ? 0 : 1)
  )
}
