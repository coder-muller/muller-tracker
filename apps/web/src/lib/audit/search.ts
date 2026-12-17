import { AUDIT_DOMAINS, type AuditDomain } from "api/audit-shared"

/** The "who" filter is a person's id, or `agent:` and an agent key's id. */
export const AGENT_ACTOR_PREFIX = "agent:"

const RISKS = ["medium", "high"] as const
const MAX_ACTOR_LENGTH = 100

/**
 * The audit screen's filters, kept in the URL so a filtered view can be
 * shared and survives a reload. Every field is optional: no field is "show
 * everything". `risk` is a minimum, and "low" would be the same as no filter,
 * so it never appears here.
 */
export type AuditSearch = {
  risk?: "medium" | "high"
  domain?: AuditDomain
  /** A user id, or `agent:` and an agent key's id. */
  actor?: string
}

/**
 * Turns whatever the URL held into valid filters. Anything invalid (a typo, an
 * old link, a retired domain) is dropped silently: the screen never shows an
 * error for a bad link, it just shows more.
 */
export function parseAuditSearch(raw: Record<string, unknown>): AuditSearch {
  const risk = RISKS.find((candidate) => candidate === raw.risk)
  const domain = AUDIT_DOMAINS.find((candidate) => candidate === raw.domain)
  // The router reads a value like "123" back as a number.
  const value = typeof raw.actor === "number" ? String(raw.actor) : raw.actor
  const trimmed = typeof value === "string" ? value.trim() : ""
  // `agent:` with no key behind it names nobody.
  const actor = trimmed === AGENT_ACTOR_PREFIX ? "" : trimmed

  return {
    ...(risk ? { risk } : {}),
    ...(domain ? { domain } : {}),
    ...(actor && actor.length <= MAX_ACTOR_LENGTH ? { actor } : {}),
  }
}
