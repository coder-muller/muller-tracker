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
  /**
   * The audit log, one query per set of filters under one prefix, so a signal
   * can read the first page of every view on screen.
   */
  auditLogs: (workspaceId: string | null) =>
    ["workspace", workspaceId, "audit", "log"] as const,
  /** The audit log under one set of filters (an infinite list of pages). */
  auditLog: (workspaceId: string | null, filters: AuditSearch) =>
    ["workspace", workspaceId, "audit", "log", filters] as const,
  /** The agents that appear in the audit log (for its "who" filter). */
  auditAgents: (workspaceId: string | null) =>
    ["workspace", workspaceId, "audit", "agents"] as const,
  /** The data snapshot of one audit entry (immutable once written). */
  auditSnapshot: (workspaceId: string | null, entryId: string) =>
    ["workspace", workspaceId, "audit", "snapshot", entryId] as const,

  /** The workspace's (non-archived) projects. */
  projects: (workspaceId: string | null) =>
    ["workspace", workspaceId, "projects"] as const,
  /** Prefix of everything about tasks: the list, each detail, each history. */
  tasks: (workspaceId: string | null) =>
    ["workspace", workspaceId, "tasks"] as const,
  /** The compact rows of every project (one list; scopes are cut from it). */
  taskRows: (workspaceId: string | null) =>
    ["workspace", workspaceId, "tasks", "rows"] as const,
  taskDetail: (workspaceId: string | null, taskId: string) =>
    ["workspace", workspaceId, "tasks", "detail", taskId] as const,
  /** A task's history (an infinite list, newest first). */
  taskEvents: (workspaceId: string | null, taskId: string) =>
    ["workspace", workspaceId, "tasks", "events", taskId] as const,
  /** A task's pull request on GitHub: state, checks and what blocks the merge. */
  taskPr: (workspaceId: string | null, taskId: string, prUrl: string | null) =>
    ["workspace", workspaceId, "tasks", "pr", taskId, prUrl] as const,
  /** Every status a task's pull request ever had here (one per linked URL). */
  taskPrs: (workspaceId: string | null, taskId: string) =>
    ["workspace", workspaceId, "tasks", "pr", taskId] as const,
  /** The workspace's GitHub installation and merge method. */
  workspaceGithub: (workspaceId: string | null) =>
    ["workspace", workspaceId, "github"] as const,
  /** The API keys of agents I created in this workspace. */
  agentKeys: (workspaceId: string | null) =>
    ["workspace", workspaceId, "agent-keys"] as const,

  /** The workspaces I belong to (better-auth `organization.list`). */
  myWorkspaces: ["workspaces", "mine"] as const,
  /** Invitations sent to my e-mail (`GET /api/account/invitations`). */
  myInvitations: ["invitations", "mine"] as const,
  /** The public preview behind an invite link. */
  invitation: (invitationId: string) => ["invitation", invitationId] as const,

  ownedWorkspaces: ["account", "owned-workspaces"] as const,
  sessions: ["account", "sessions"] as const,
  /** My GitHub connection (the account that merges in my name). */
  accountGithub: ["account", "github"] as const,
  /** The platform's GitHub App (/admin). */
  adminGithub: ["admin", "github"] as const,
  /** My registered passkeys (better-auth `passkey.listUserPasskeys`). */
  passkeys: ["account", "passkeys"] as const,

  /** Prefix of every cached page of the platform's accounts (/admin). */
  adminUsers: ["admin", "users"] as const,
  /** The accounts under one search (an infinite list of pages). */
  adminUserSearch: (q: string) => ["admin", "users", q] as const,
  /** Prefix of every cached activity report of the platform (/admin). */
  adminActivity: ["admin", "activity"] as const,
  /** One period and metric's report, in the admin's time zone. */
  adminActivityReport: (range: string, metric: string, tz: string) =>
    ["admin", "activity", range, metric, tz] as const,
} as const
