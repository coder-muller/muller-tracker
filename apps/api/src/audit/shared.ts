/**
 * Shared by the API and the web (`api/audit-shared`): the audit log's action
 * catalog and wire shapes. This file must never import anything server-only.
 */

export const AUDIT_RISKS = ["low", "medium", "high"] as const
export type AuditRisk = (typeof AUDIT_RISKS)[number]

export const AUDIT_DOMAINS = [
  "workspace",
  "member",
  "invitation",
  "project",
  "task",
  "agent",
] as const
export type AuditDomain = (typeof AUDIT_DOMAINS)[number]

/**
 * Every action the log records, with its risk. This map is the single source
 * of truth for risk and is intentionally not stored: retuning a level here
 * applies to the whole history with no backfill.
 */
export const AUDIT_ACTIONS = {
  "workspace.create": { risk: "low" },
  "workspace.update": { risk: "medium" },
  "workspace.transfer": { risk: "high" },
  "member.join": { risk: "low" },
  "member.leave": { risk: "low" },
  "member.update": { risk: "high" },
  "member.access": { risk: "high" },
  "member.projects": { risk: "medium" },
  "member.remove": { risk: "high" },
  "invitation.create": { risk: "medium" },
  "invitation.resend": { risk: "low" },
  "invitation.cancel": { risk: "low" },
  "invitation.reject": { risk: "low" },
  "project.create": { risk: "low" },
  "project.update": { risk: "medium" },
  "project.archive": { risk: "medium" },
  "task.create": { risk: "low" },
  "task.update": { risk: "low" },
  "task.move": { risk: "low" },
  "task.claim": { risk: "low" },
  "task.release": { risk: "low" },
  "task.expire": { risk: "low" },
  "task.submit": { risk: "low" },
  "task.approve": { risk: "medium" },
  "task.return": { risk: "medium" },
  "task.complete": { risk: "low" },
  "task.merge": { risk: "high" },
  "task.pr": { risk: "low" },
  "task.review_head": { risk: "medium" },
  "task.image_add": { risk: "low" },
  "task.image_remove": { risk: "low" },
  "task.delivery_image_add": { risk: "low" },
  "task.delete": { risk: "high" },
  "agent.create": { risk: "medium" },
  "agent.update": { risk: "low" },
  "agent.revoke": { risk: "medium" },
} as const satisfies Record<string, { risk: AuditRisk }>

export type AuditAction = keyof typeof AUDIT_ACTIONS

const ACTIONS = Object.keys(AUDIT_ACTIONS).filter(isAuditAction)

export function isAuditAction(value: unknown): value is AuditAction {
  return typeof value === "string" && Object.hasOwn(AUDIT_ACTIONS, value)
}

/** Entries of a retired or unknown action read as the lowest risk. */
export function riskOf(action: string): AuditRisk {
  return isAuditAction(action) ? AUDIT_ACTIONS[action].risk : "low"
}

export function domainOf(action: string): AuditDomain | null {
  const domain = action.split(".")[0]
  return AUDIT_DOMAINS.find((candidate) => candidate === domain) ?? null
}

/** Negative when `a` is the lower risk, like a sort comparator. */
export function compareRisk(a: AuditRisk, b: AuditRisk): number {
  return AUDIT_RISKS.indexOf(a) - AUDIT_RISKS.indexOf(b)
}

/** The actions whose risk is `risk` or higher: how a risk filter is stored-free. */
export function actionsAtLeast(risk: AuditRisk): AuditAction[] {
  return ACTIONS.filter(
    (action) => compareRisk(AUDIT_ACTIONS[action].risk, risk) >= 0
  )
}

export function actionsIn(domain: AuditDomain): AuditAction[] {
  return ACTIONS.filter((action) => domainOf(action) === domain)
}

import type { AgentAvatar } from "../tasks/shared"
import type { MarkPalette, MarkShape } from "../workspaces/shared"

/** One field that changed. */
export type AuditChange =
  | {
      field: "name" | "label" | "logo" | "email"
      from: string | null
      to: string | null
    }
  /** A workspace's drawn mark: its two halves are one change. */
  | { field: "mark"; from: AuditMark; to: AuditMark }
  /** An agent key's look: palette and icon. */
  | { field: "avatar"; from: AgentAvatar | null; to: AgentAvatar }
  /** Entries like "member.update". */
  | { field: "permissions"; added: string[]; removed: string[] }
  /** A task's title, priority, status or pull request (status and priority as their codes). */
  | {
      field: "title" | "priority" | "status" | "pr"
      from: string | null
      to: string | null
    }
  /** A task's description: its text is too long for a line, so only that it changed. */
  | { field: "description" }

export type AuditMark = { shape: MarkShape; palette: MarkPalette }

export type AuditDetails = {
  changes?: AuditChange[]
  /** What a person joined, was invited or left with (see `presetOf`). */
  accessPreset?: "basic" | "full" | "custom"
  email?: string
  count?: number
  note?: string
  /** The project a task or project entry belongs to (who may see it). */
  projectId?: string
  /** The agent whose claim an "expire" entry ended. */
  holder?: string
  /** The pull request a "merge" entry merged. */
  merge?: {
    repo: string
    number: number
    /** Null when the pull request was already merged on GitHub. */
    method: string | null
    /** The commit that landed on the base branch. */
    sha: string
    /** The head that was reviewed and merged. */
    headSha: string
  }
}

/** Who did it: a person (`id`), an agent through its key (`agent`), or the system (neither). */
export type WireAuditActor = {
  id: string | null
  name: string
  image: string | null
  agent?: { keyId: string; avatar: AgentAvatar | null }
}

/** An agent that acted in the workspace, for the "who" filter. */
export type AuditAgent = {
  keyId: string
  name: string
  avatar: AgentAvatar | null
}

export type WireAuditEntry = {
  id: string
  action: string
  domain: AuditDomain | null
  risk: AuditRisk
  at: string
  actor: WireAuditActor | null
  target: { id: string; label: string } | null
  details: AuditDetails
  /** Whether a data snapshot (`AuditSnapshot`) exists for the entry. */
  hasData: boolean
}

/** The JSON data an entry kept: a full record, or only the changed fields. */
export type AuditSnapshot = {
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

export type AuditPage = {
  entries: WireAuditEntry[]
  nextCursor: string | null
}

export const AUDIT_PAGE_SIZE = 50
export const AUDIT_PAGE_MAX = 100
