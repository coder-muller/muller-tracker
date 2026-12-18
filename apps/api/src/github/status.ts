import { isAppConfigured } from "./app-store"
import {
  bool,
  field,
  githubCall,
  GithubUnavailableError,
  list,
  num,
  str,
} from "./http"
import {
  installationToken,
  readInstallation,
  type WorkspaceInstallation,
} from "./installation"
import {
  allowedMethodsOf,
  blockersOf,
  checksStateOf,
  defaultMethodOf,
  type MergeMethod,
  type PrCheck,
  type PrState,
  type PrStatus,
  type PrStatusUnavailableReason,
} from "./shared"

export type PrRef = { owner: string; repo: string; number: number }

/** `https://github.com/o/r/pull/12` as its parts; null for anything else. */
export function parsePrUrl(url: string | null): PrRef | null {
  if (!url) return null
  const match =
    /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/([1-9][0-9]*)$/.exec(
      url
    )
  if (!match?.[1] || !match[2] || !match[3]) return null
  // `.` and `..` would walk out of the repository path when sent to GitHub.
  if ([match[1], match[2]].some((part) => part === "." || part === "..")) {
    return null
  }
  return { owner: match[1], repo: match[2], number: Number(match[3]) }
}

// ---------------------------------------------------------------------------
// Mapping GitHub's answers
// ---------------------------------------------------------------------------

/** A check run: only a completed one has a verdict. */
export function mapCheckRun(run: unknown): PrCheck | null {
  const name = str(run, "name")
  if (!name) return null
  const status = str(run, "status")
  const conclusion = str(run, "conclusion")
  let state: PrCheck["state"] = "pending"
  if (status === "completed") {
    if (conclusion === "success") state = "success"
    else if (conclusion === "skipped") state = "skipped"
    else if (conclusion === "neutral" || conclusion === "stale")
      state = "neutral"
    else state = "failure"
  }
  const started = Date.parse(str(run, "started_at") ?? "")
  const completed = Date.parse(str(run, "completed_at") ?? "")
  const durationMs =
    state !== "pending" &&
    Number.isFinite(started) &&
    Number.isFinite(completed)
      ? Math.max(0, completed - started)
      : null
  return {
    name,
    state,
    durationMs,
    url: str(run, "html_url") ?? str(run, "details_url") ?? null,
  }
}

/** A commit status (the older kind of check): `error` counts as a failure. */
export function mapCommitStatus(status: unknown): PrCheck | null {
  const name = str(status, "context")
  if (!name) return null
  const raw = str(status, "state")
  const state: PrCheck["state"] =
    raw === "success" ? "success" : raw === "pending" ? "pending" : "failure"
  return {
    name,
    state,
    durationMs: null,
    url: str(status, "target_url") ?? null,
  }
}

export function prStateOf(pull: unknown): PrState {
  if (bool(pull, "merged") === true) return "merged"
  if (str(pull, "state") === "closed") return "closed"
  return bool(pull, "draft") === true ? "draft" : "open"
}

/** What GitHub knows of a pull request, whoever asks (no viewer in it). */
export type PrData = {
  url: string
  owner: string
  repo: string
  number: number
  title: string
  state: PrState
  headRef: string
  baseRef: string
  headSha: string
  /** The commit a merged pull request landed as; null while it is not merged. */
  mergeCommitSha: string | null
  additions: number
  deletions: number
  checks: PrCheck[]
  mergeable: boolean | null
  allowedMethods: MergeMethod[]
  fetchedAt: string
}

export function mapPull(
  ref: PrRef,
  pull: unknown,
  checks: PrCheck[],
  allowedMethods: MergeMethod[],
  fetchedAt: Date
): PrData | null {
  const headSha = str(field(pull, "head"), "sha")
  if (!headSha) return null
  const mergeable = field(pull, "mergeable")
  return {
    url: `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`,
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    title: str(pull, "title") ?? "",
    state: prStateOf(pull),
    headRef: str(field(pull, "head"), "ref") ?? "",
    baseRef: str(field(pull, "base"), "ref") ?? "",
    headSha,
    mergeCommitSha: str(pull, "merge_commit_sha") ?? null,
    additions: num(pull, "additions") ?? 0,
    deletions: num(pull, "deletions") ?? 0,
    checks,
    mergeable: typeof mergeable === "boolean" ? mergeable : null,
    allowedMethods,
    fetchedAt: fetchedAt.toISOString(),
  }
}

// ---------------------------------------------------------------------------
// Reading it
// ---------------------------------------------------------------------------

const CACHE_MS = 30_000
const CACHE_MAX = 500
const cache = new Map<string, { at: number; data: PrData }>()

/** For tests: forget cached pull requests. */
export function clearPrCache() {
  cache.clear()
}

function remember(key: string, data: PrData) {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, { at: Date.now(), data })
}

type ReadResult =
  | { ok: true; data: PrData }
  | { ok: false; reason: "not_installed" }

async function readPr(token: string, ref: PrRef): Promise<ReadResult> {
  const repoPath = `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`
  const pullResponse = await githubCall(`${repoPath}/pulls/${ref.number}`, {
    token,
  })
  if (pullResponse.rateLimited) throw new GithubUnavailableError()
  if (pullResponse.status === 404 || pullResponse.status === 403) {
    return { ok: false, reason: "not_installed" }
  }
  if (!pullResponse.ok) throw new GithubUnavailableError()
  const pull = pullResponse.json
  const headSha = str(field(pull, "head"), "sha")
  if (!headSha) throw new GithubUnavailableError()

  const [runs, statuses] = await Promise.all([
    githubCall(`${repoPath}/commits/${headSha}/check-runs?per_page=100`, {
      token,
    }),
    githubCall(`${repoPath}/commits/${headSha}/status?per_page=100`, { token }),
  ])
  for (const response of [runs, statuses]) {
    // The app may not hold these permissions yet: no checks then, but an outage is an outage.
    if (response.status >= 500) throw new GithubUnavailableError()
  }
  const checks = [
    ...(runs.ok ? list(runs.json, "check_runs").map(mapCheckRun) : []),
    ...(statuses.ok
      ? list(statuses.json, "statuses").map(mapCommitStatus)
      : []),
  ].filter((check): check is PrCheck => check !== null)

  let flags = field(field(pull, "base"), "repo")
  if (
    bool(flags, "allow_merge_commit") === undefined &&
    bool(flags, "allow_squash_merge") === undefined &&
    bool(flags, "allow_rebase_merge") === undefined
  ) {
    const repoResponse = await githubCall(repoPath, { token })
    if (repoResponse.ok) flags = repoResponse.json
  }
  const data = mapPull(
    ref,
    pull,
    checks,
    allowedMethodsOf({
      allow_merge_commit: bool(flags, "allow_merge_commit"),
      allow_squash_merge: bool(flags, "allow_squash_merge"),
      allow_rebase_merge: bool(flags, "allow_rebase_merge"),
    }),
    new Date()
  )
  if (!data) throw new GithubUnavailableError()
  return { ok: true, data }
}

export type LoadedPr =
  | { ok: true; data: PrData; installation: WorkspaceInstallation }
  | { ok: false; reason: Exclude<PrStatusUnavailableReason, "no_pr"> }

/**
 * A task's pull request as GitHub has it now, read with the installation's
 * token. Held ~30s per pull request (`fresh` skips it). Never throws for
 * GitHub's own trouble: that is `github_unavailable`.
 */
export async function loadPr(
  organizationId: string,
  ref: PrRef,
  options: { fresh?: boolean } = {}
): Promise<LoadedPr> {
  if (!(await isAppConfigured())) {
    return { ok: false, reason: "app_not_configured" }
  }
  const installation = await readInstallation(organizationId)
  if (!installation) return { ok: false, reason: "not_installed" }
  const key = `${installation.installationId}/${ref.owner}/${ref.repo}#${ref.number}`
  const hit = cache.get(key)
  if (!options.fresh && hit && Date.now() - hit.at < CACHE_MS) {
    return { ok: true, data: hit.data, installation }
  }
  try {
    const token = await installationToken(installation.installationId)
    if (!token.ok) return { ok: false, reason: token.reason }
    const read = await readPr(token.token, ref)
    if (!read.ok) return read
    remember(key, read.data)
    return { ok: true, data: read.data, installation }
  } catch (error) {
    if (error instanceof GithubUnavailableError) {
      return { ok: false, reason: "github_unavailable" }
    }
    throw error
  }
}

/** Drops one pull request from the cache (after a merge changed it). */
export function forgetPr(installationId: number, ref: PrRef) {
  cache.delete(`${installationId}/${ref.owner}/${ref.repo}#${ref.number}`)
}

/**
 * The head the app sees now, or null for any reason it cannot (no app, not
 * installed, GitHub down): one call, never throws on GitHub's account.
 */
export async function readHeadSha(
  organizationId: string,
  prUrl: string | null
): Promise<string | null> {
  const ref = parsePrUrl(prUrl)
  if (!ref) return null
  try {
    if (!(await isAppConfigured())) return null
    const installation = await readInstallation(organizationId)
    if (!installation) return null
    const token = await installationToken(installation.installationId)
    if (!token.ok) return null
    const response = await githubCall(
      `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/pulls/${ref.number}`,
      { token: token.token }
    )
    return response.ok
      ? (str(field(response.json, "head"), "sha") ?? null)
      : null
  } catch {
    return null
  }
}

/** What GitHub knows plus what only the viewer and the task add. */
export function toPrStatus(
  data: PrData,
  context: {
    workspaceMethod: MergeMethod
    reviewedSha: string | null
    connected: boolean
    canMerge: boolean
  }
): PrStatus {
  // The merge commit is for the server: the wire type does not carry it.
  const { mergeCommitSha: _landed, ...wire } = data
  return {
    ...wire,
    checksState: checksStateOf(data.checks),
    defaultMethod: defaultMethodOf(
      data.allowedMethods,
      context.workspaceMethod
    ),
    reviewedSha: context.reviewedSha,
    blockers: blockersOf({
      state: data.state,
      checks: data.checks,
      mergeable: data.mergeable,
      baseRef: data.baseRef,
      headSha: data.headSha,
      reviewedSha: context.reviewedSha,
      connected: context.connected,
      canMerge: context.canMerge,
    }),
  }
}
