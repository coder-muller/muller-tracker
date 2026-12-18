import { ApiError } from "../http/errors"
import { userToken } from "./connection"
import {
  githubCall,
  GithubUnavailableError,
  messageOf,
  str,
  type GithubResponse,
} from "./http"
import {
  blockersOf,
  defaultMethodOf,
  type MergeMethod,
  type MergeRequest,
  type PrBlocker,
} from "./shared"
import { forgetPr, loadPr, parsePrUrl, type PrData, type PrRef } from "./status"

export type MergedPr = {
  owner: string
  repo: string
  number: number
  /** Null when the pull request was merged somewhere else and the method is unknown. */
  method: MergeMethod | null
  /** The merge happened before this call (on GitHub's side): nothing was sent. */
  alreadyMerged: boolean
  /** The commit that landed on the base branch (the reviewed head if GitHub did not say). */
  sha: string
  headSha: string
  url: string
}

export function refuse(
  status: 409 | 502,
  code: string,
  message: string,
  extra: Record<string, unknown> = {}
): never {
  throw new ApiError(status, code, message, extra)
}

/** What the person asked for and the PR's data say whether the merge may even be tried. */
function checkMergeable(input: {
  data: PrData
  request: MergeRequest
  workspaceMethod: MergeMethod
  reviewedSha: string | null
}): { method: MergeMethod; blockers: PrBlocker[] } {
  const { data, request } = input
  if (data.state === "closed") {
    refuse(409, "NOT_MERGEABLE", "The pull request is closed")
  }
  const method =
    request.method ??
    defaultMethodOf(data.allowedMethods, input.workspaceMethod)
  if (!method || !data.allowedMethods.includes(method)) {
    refuse(
      409,
      "METHOD_NOT_ALLOWED",
      "The repository does not allow this merge method",
      { allowedMethods: data.allowedMethods }
    )
  }
  if (request.expectedHeadSha !== data.headSha) {
    refuse(
      409,
      "HEAD_MOVED",
      "The pull request changed after it was reviewed: review it again",
      { headSha: data.headSha }
    )
  }
  const blockers = blockersOf({
    state: data.state,
    checks: data.checks,
    mergeable: data.mergeable,
    baseRef: data.baseRef,
    headSha: data.headSha,
    reviewedSha: input.reviewedSha,
    connected: true,
    canMerge: true,
  })
  if (blockers.length > 0) {
    refuse(409, "BLOCKED", "The pull request cannot be merged yet", {
      blockers,
    })
  }
  return { method, blockers }
}

/** The pull request as GitHub has it right now, or the refusal that says why not. */
export async function loadFreshPr(organizationId: string, ref: PrRef) {
  const loaded = await loadPr(organizationId, ref, { fresh: true })
  if (loaded.ok) return loaded
  if (loaded.reason === "app_not_configured") {
    refuse(409, "APP_NOT_CONFIGURED", "The GitHub App is not set up")
  }
  if (loaded.reason === "not_installed") {
    refuse(
      409,
      "NOT_INSTALLED",
      "The GitHub App is not installed on this repository"
    )
  }
  return refuse(502, "GITHUB_UNAVAILABLE", "GitHub is not answering: try again")
}

/**
 * Merges the task's pull request on GitHub with the person's own token (so
 * GitHub shows who did it and applies their permissions and the branch
 * protection). Everything here fails before touching the task: the caller
 * records the change only after this returns.
 */
export async function mergePullRequest(input: {
  organizationId: string
  userId: string
  prUrl: string | null
  reviewedSha: string | null
  request: MergeRequest
}): Promise<MergedPr> {
  const ref = parsePrUrl(input.prUrl)
  if (!ref) refuse(409, "NO_PR", "The task has no pull request linked")
  const token = await userToken(input.userId)

  const loaded = await loadFreshPr(input.organizationId, ref)
  const { data, installation } = loaded
  // Merged on GitHub already (by hand, or by an earlier attempt that was cut short):
  // there is nothing to send, only the task to close.
  if (data.state === "merged") {
    return landed(ref, data, null, input.request.expectedHeadSha)
  }
  const { method } = checkMergeable({
    data,
    request: input.request,
    workspaceMethod: installation.mergeMethod,
    reviewedSha: input.reviewedSha,
  })

  let response: GithubResponse
  try {
    response = await githubCall(
      `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/pulls/${ref.number}/merge`,
      {
        method: "PUT",
        token,
        body: {
          sha: input.request.expectedHeadSha,
          merge_method: method,
        },
      }
    )
  } catch (error) {
    // No answer (a timeout, a dropped connection): GitHub may have merged anyway.
    if (!(error instanceof GithubUnavailableError)) throw error
    return recoverMerge(input, ref, installation.installationId, method)
  }
  if (response.status >= 500) {
    return recoverMerge(input, ref, installation.installationId, method)
  }
  if (!response.ok) {
    const message = messageOf(response)
    if (response.status === 401) {
      refuse(
        409,
        "TOKEN_EXPIRED",
        "Your GitHub connection expired: connect your GitHub account again",
        { githubMessage: message }
      )
    }
    if (response.status === 409) {
      forgetPr(installation.installationId, ref)
      refuse(409, "HEAD_MOVED", message, { githubMessage: message })
    }
    if (response.status === 405) {
      forgetPr(installation.installationId, ref)
      refuse(409, "NOT_MERGEABLE", message, { githubMessage: message })
    }
    refuse(409, "GITHUB_REFUSED", message, { githubMessage: message })
  }
  forgetPr(installation.installationId, ref)
  return {
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    method,
    alreadyMerged: false,
    sha: str(response.json, "sha") ?? input.request.expectedHeadSha,
    headSha: input.request.expectedHeadSha,
    url: data.url,
  }
}

function landed(
  ref: PrRef,
  data: PrData,
  method: MergeMethod | null,
  fallbackSha: string
): MergedPr {
  return {
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    method,
    alreadyMerged: method === null,
    sha: data.mergeCommitSha ?? data.headSha,
    headSha: data.headSha || fallbackSha,
    url: data.url,
  }
}

/**
 * The merge call got no usable answer: read the pull request again, fresh. If
 * it is merged the call did land, so the task closes; otherwise GitHub is
 * simply not answering.
 */
async function recoverMerge(
  input: { organizationId: string; request: MergeRequest },
  ref: PrRef,
  installationId: number,
  method: MergeMethod
): Promise<MergedPr> {
  forgetPr(installationId, ref)
  const again = await loadPr(input.organizationId, ref, { fresh: true })
  if (again.ok && again.data.state === "merged") {
    return landed(ref, again.data, method, input.request.expectedHeadSha)
  }
  return refuse(502, "GITHUB_UNAVAILABLE", "GitHub is not answering: try again")
}
