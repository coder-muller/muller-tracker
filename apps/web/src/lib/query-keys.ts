import type { AuditSearch } from "@/lib/audit/search"

/**
 * Every query key in one place. Anything about the active workspace starts with
 * `["workspace", workspaceId]`, so switching workspaces never shows another
 * workspace's data and one `invalidateQueries({ queryKey: ["workspace"] })`
 * refreshes them all.
 */
export const queryKeys = {
  /** Prefix of everything scoped to a workspace. */
  workspaceScope: ["workspace"] as const,
  current: (workspaceId: string | null) =>
    ["workspace", workspaceId, "current"] as const,
  members: (workspaceId: string | null) =>
    ["workspace", workspaceId, "members"] as const,
  /** Prefix of every cached page of the workspace's audit log. */
  audit: (workspaceId: string | null) =>
    ["workspace", workspaceId, "audit"] as const,
  /** The audit log under one set of filters (an infinite list of pages). */
  auditLog: (workspaceId: string | null, filters: AuditSearch) =>
    ["workspace", workspaceId, "audit", filters] as const,
  /** The data snapshot of one audit entry (immutable once written). */
  auditSnapshot: (workspaceId: string | null, entryId: string) =>
    ["workspace", workspaceId, "audit", "snapshot", entryId] as const,

  /** The workspaces I belong to (better-auth `organization.list`). */
  myWorkspaces: ["workspaces", "mine"] as const,
  /** Invitations sent to my e-mail (`GET /api/account/invitations`). */
  myInvitations: ["invitations", "mine"] as const,
  /** The public preview behind an invite link. */
  invitation: (invitationId: string) => ["invitation", invitationId] as const,

  ownedWorkspaces: ["account", "owned-workspaces"] as const,
  sessions: ["account", "sessions"] as const,
  /** My registered passkeys (better-auth `passkey.listUserPasskeys`). */
  passkeys: ["account", "passkeys"] as const,
} as const
