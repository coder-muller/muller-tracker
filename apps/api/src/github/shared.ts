/**
 * Shared by the API and the web (`api/github-shared`): the GitHub App's wire
 * shapes and the pure rules that decide whether a pull request can be merged.
 * This file must never import anything server-only.
 */

// ---------------------------------------------------------------------------
// Merge methods
// ---------------------------------------------------------------------------

export const MERGE_METHODS = ["merge", "squash", "rebase"] as const
export type MergeMethod = (typeof MERGE_METHODS)[number]

export const DEFAULT_MERGE_METHOD: MergeMethod = "squash"

export const MERGE_METHOD_LABEL: Record<MergeMethod, string> = {
  merge: "Merge commit",
  squash: "Squash",
  rebase: "Rebase",
}

export function isMergeMethod(value: unknown): value is MergeMethod {
  return MERGE_METHODS.some((method) => method === value)
}

/** The `allow_*` flags of a repository, as GitHub names them. */
export type RepoMergeFlags = {
  allow_merge_commit?: boolean | undefined
  allow_squash_merge?: boolean | undefined
  allow_rebase_merge?: boolean | undefined
}

/** The methods the repository allows, in catalog order. A flag GitHub left out counts as allowed. */
export function allowedMethodsOf(flags: RepoMergeFlags): MergeMethod[] {
  return MERGE_METHODS.filter((method) => {
    const flag =
      method === "merge"
        ? flags.allow_merge_commit
        : method === "squash"
          ? flags.allow_squash_merge
          : flags.allow_rebase_merge
    return flag !== false
  })
}

/** The workspace's method when the repository allows it, else the first allowed one. */
export function defaultMethodOf(
  allowed: readonly MergeMethod[],
  preferred: MergeMethod
): MergeMethod | null {
  if (allowed.includes(preferred)) return preferred
  return allowed[0] ?? null
}

// ---------------------------------------------------------------------------
// Pull request status
// ---------------------------------------------------------------------------

export const PR_STATES = ["open", "draft", "merged", "closed"] as const
export type PrState = (typeof PR_STATES)[number]

export const CHECK_STATES = [
  "pending",
  "success",
  "failure",
  "neutral",
  "skipped",
] as const
export type CheckState = (typeof CHECK_STATES)[number]

export type PrCheck = {
  name: string
  state: CheckState
  /** How long the run took; null while it runs or for a commit status. */
  durationMs: number | null
  url: string | null
}

export type ChecksState = "pending" | "success" | "failure" | "none"

/** What stops a merge right now. `code` tells them apart. */
export type PrBlocker =
  | { code: "checks_pending"; pending: number; total: number }
  | { code: "checks_failing"; failing: string[] }
  | { code: "conflict"; base: string }
  | { code: "head_moved"; reviewedSha: string; headSha: string }
  | { code: "draft" }
  | { code: "not_connected" }
  | { code: "no_permission" }

export type PrStatus = {
  url: string
  owner: string
  repo: string
  number: number
  title: string
  state: PrState
  headRef: string
  baseRef: string
  headSha: string
  additions: number
  deletions: number
  checks: PrCheck[]
  checksState: ChecksState
  /** `null` while GitHub is still computing it. */
  mergeable: boolean | null
  allowedMethods: MergeMethod[]
  /** What the merge button uses unless the person picks another; null if the repository allows none. */
  defaultMethod: MergeMethod | null
  /** The head the task was submitted for review at; null when the app could not read it then. */
  reviewedSha: string | null
  blockers: PrBlocker[]
  fetchedAt: string
}

export type PrStatusUnavailableReason =
  | "no_pr"
  | "app_not_configured"
  | "not_installed"
  | "github_unavailable"

export type PrStatusResponse =
  | { status: PrStatus }
  | { status: null; reason: PrStatusUnavailableReason }

/** The state of a set of checks as one dot: any failure wins, then any pending. */
export function checksStateOf(checks: readonly PrCheck[]): ChecksState {
  if (checks.length === 0) return "none"
  if (checks.some((check) => check.state === "failure")) return "failure"
  if (checks.some((check) => check.state === "pending")) return "pending"
  return "success"
}

export type BlockerInput = {
  state: PrState
  checks: readonly PrCheck[]
  mergeable: boolean | null
  baseRef: string
  headSha: string
  reviewedSha: string | null
  /** The viewer connected their GitHub account. */
  connected: boolean
  /** The viewer holds `task.merge`. */
  canMerge: boolean
}

/**
 * Everything that stops this person from merging now, most basic first. A
 * pull request already merged or closed has nothing to block: it is not
 * mergeable at all, which its state says.
 */
export function blockersOf(input: BlockerInput): PrBlocker[] {
  if (input.state === "merged" || input.state === "closed") return []
  const blockers: PrBlocker[] = []
  if (!input.canMerge) blockers.push({ code: "no_permission" })
  if (!input.connected) blockers.push({ code: "not_connected" })
  if (input.state === "draft") blockers.push({ code: "draft" })
  if (input.mergeable === false) {
    blockers.push({ code: "conflict", base: input.baseRef })
  }
  if (input.reviewedSha !== null && input.reviewedSha !== input.headSha) {
    blockers.push({
      code: "head_moved",
      reviewedSha: input.reviewedSha,
      headSha: input.headSha,
    })
  }
  const failing = input.checks
    .filter((check) => check.state === "failure")
    .map((check) => check.name)
  if (failing.length > 0) blockers.push({ code: "checks_failing", failing })
  const pending = input.checks.filter((check) => check.state === "pending")
  if (pending.length > 0) {
    blockers.push({
      code: "checks_pending",
      pending: pending.length,
      total: input.checks.length,
    })
  }
  return blockers
}

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

export type MergeRequest = {
  /** The head the person saw; the merge is refused if the pull request moved. */
  expectedHeadSha: string
  /** Another method for this merge only; the default applies without it. */
  method?: MergeMethod | undefined
  /** Approve first (the task is "Para revisar"). */
  approve: boolean
}

/** The `code` of a refused merge (the body is `{ code, message, ... }`). */
export const MERGE_ERROR_CODES = [
  "NO_PR",
  "APP_NOT_CONFIGURED",
  "NOT_INSTALLED",
  "NOT_CONNECTED",
  "TOKEN_EXPIRED",
  "INVALID_STATUS",
  "BLOCKED",
  "HEAD_MOVED",
  "NOT_MERGEABLE",
  "METHOD_NOT_ALLOWED",
  "GITHUB_REFUSED",
  "GITHUB_UNAVAILABLE",
] as const
export type MergeErrorCode = (typeof MERGE_ERROR_CODES)[number]

/** `fez merge do PR #12 (squash, abc1234)`: the history line of a merge. */
export function mergeNote(
  number: number,
  method: MergeMethod,
  sha: string
): string {
  return `fez merge do PR #${number} (${method}, ${sha.slice(0, 7)})`
}

/** `PR #12 já estava mergeado no GitHub (abc1234)`: the history line when the merge happened elsewhere. */
export function alreadyMergedNote(number: number, sha: string): string {
  return `PR #${number} já estava mergeado no GitHub (${sha.slice(0, 7)})`
}

// ---------------------------------------------------------------------------
// The app, the person and the workspace
// ---------------------------------------------------------------------------

/** The platform's GitHub App as the admin sees it (never its secrets). */
export type GithubAppConfig = {
  appId: number
  slug: string
  ownerLogin: string
  htmlUrl: string
  /** Where the app's settings live on GitHub. */
  settingsUrl: string
  createdAt: string
}

export type GithubAdminState = {
  app: GithubAppConfig | null
}

/** To POST as a form (`manifest` field) to `action`; `state` is already in `action`. */
export type GithubManifestStart = {
  action: string
  manifest: Record<string, unknown>
  state: string
}

export type GithubConnection = {
  githubUserId: number
  login: string
  avatarUrl: string | null
  connectedAt: string
}

export type GithubAccountState = {
  appConfigured: boolean
  connection: GithubConnection | null
}

export type GithubInstallation = {
  accountLogin: string
  accountType: "User" | "Organization"
  repositorySelection: "all" | "selected"
  /** Where to change the repositories on GitHub. */
  manageUrl: string
}

export type WorkspaceGithub = {
  appConfigured: boolean
  installed: boolean
  installation: GithubInstallation | null
  mergeMethod: MergeMethod
  /** Whether the viewer may install, unlink and change the method. */
  canManage: boolean
  /** Starts the install on GitHub; null unless the viewer can manage and nothing is installed yet. */
  installUrl: string | null
}

/** Where a GitHub callback sends the browser back, in `?github=` of the page. */
export const GITHUB_RETURN_RESULTS = [
  "configured",
  "connected",
  "installed",
  "updated",
  "error",
] as const
