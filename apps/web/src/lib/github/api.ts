import { api, unwrap } from "@/lib/api"
import type {
  GithubAccountState,
  GithubAdminState,
  GithubManifestStart,
  MergeRequest,
  PrStatusResponse,
  WorkspaceGithub,
  MergeMethod,
} from "api/github-shared"
import type { TaskDetail } from "@/lib/tasks/shared"

/** Every GitHub call of the web, in one place. */

const workspaceGithub = api.api.workspaces.github
const accountGithub = api.api.account.github
const adminGithub = api.api.admin.github

export function fetchTaskPr(
  taskId: string,
  fresh: boolean
): Promise<PrStatusResponse> {
  return unwrap(
    api.api.workspaces.tasks[":id"]["pull-request"].$get({
      param: { id: taskId },
      query: fresh ? { fresh: "1" } : {},
    })
  )
}

export type MergeResult = {
  task: TaskDetail
  merge: {
    method: MergeMethod | null
    sha: string
    number: number
    url: string
  }
}

export function mergeTask(
  taskId: string,
  body: MergeRequest
): Promise<MergeResult> {
  return unwrap(
    api.api.workspaces.tasks[":id"].merge.$post({
      param: { id: taskId },
      json: body,
    })
  )
}

/** "Já revisei": the person looked at what was pushed after the review. */
export function acceptReviewedHead(
  taskId: string,
  headSha: string
): Promise<{ task: TaskDetail }> {
  return unwrap(
    api.api.workspaces.tasks[":id"]["review-head"].$post({
      param: { id: taskId },
      json: { headSha },
    })
  )
}

export function fetchWorkspaceGithub(): Promise<WorkspaceGithub> {
  return unwrap(workspaceGithub.$get())
}

export function patchWorkspaceGithub(
  mergeMethod: MergeMethod
): Promise<WorkspaceGithub> {
  return unwrap(workspaceGithub.$patch({ json: { mergeMethod } }))
}

export async function startInstall(returnTo: string): Promise<string> {
  const { url } = await unwrap(
    workspaceGithub.install.$post({ json: { returnTo } })
  )
  return url
}

export function unlinkInstallation(): Promise<{ unlinked: boolean }> {
  return unwrap(workspaceGithub.$delete())
}

export function fetchAccountGithub(): Promise<GithubAccountState> {
  return unwrap(accountGithub.$get())
}

export async function startConnect(returnTo: string): Promise<string> {
  const { url } = await unwrap(
    accountGithub.connect.$post({ json: { returnTo } })
  )
  return url
}

export function disconnectGithub(): Promise<{ disconnected: boolean }> {
  return unwrap(accountGithub.$delete())
}

export function fetchAdminGithub(): Promise<GithubAdminState> {
  return unwrap(adminGithub.$get())
}

export function startManifest(org: string): Promise<GithubManifestStart> {
  return unwrap(adminGithub.manifest.$post({ json: org ? { org } : {} }))
}
