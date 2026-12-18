import { ApiError } from "../http/errors"
import { userToken } from "./connection"
import { githubCall, messageOf, str } from "./http"
import {
  blockersOf,
  defaultMethodOf,
  type MergeMethod,
  type MergeRequest,
  type PrBlocker,
} from "./shared"
import { forgetPr, loadPr, parsePrUrl, type PrData } from "./status"

export type MergedPr = {
  owner: string
  repo: string
  number: number
  method: MergeMethod
  /** The commit that landed on the base branch (the reviewed head if GitHub did not say). */
  sha: string
  headSha: string
  url: string
}

function refuse(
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
  if (data.state === "merged") {
    refuse(409, "NOT_MERGEABLE", "The pull request is already merged")
  }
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

  const loaded = await loadPr(input.organizationId, ref, { fresh: true })
  if (!loaded.ok) {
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
    refuse(502, "GITHUB_UNAVAILABLE", "GitHub is not answering: try again")
  }
  const { data, installation } = loaded
  const { method } = checkMergeable({
    data,
    request: input.request,
    workspaceMethod: installation.mergeMethod,
    reviewedSha: input.reviewedSha,
  })

  const response = await githubCall(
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
    if (response.status >= 500) {
      refuse(502, "GITHUB_UNAVAILABLE", message)
    }
    refuse(409, "GITHUB_REFUSED", message, { githubMessage: message })
  }
  forgetPr(installation.installationId, ref)
  return {
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    method,
    sha: str(response.json, "sha") ?? input.request.expectedHeadSha,
    headSha: input.request.expectedHeadSha,
    url: data.url,
  }
}
