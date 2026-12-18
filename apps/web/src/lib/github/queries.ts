import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import type { MergeMethod, PrStatus, PrStatusResponse } from "api/github-shared"

import { apiErrorMessage, isApiError } from "@/lib/api"
import {
  acceptReviewedHead,
  disconnectGithub,
  fetchAccountGithub,
  fetchAdminGithub,
  fetchTaskPr,
  fetchWorkspaceGithub,
  patchWorkspaceGithub,
  unlinkInstallation,
} from "@/lib/github/api"
import { queryKeys } from "@/lib/query-keys"
import { settleTask } from "@/lib/tasks/cache"
import { refreshEventsHead } from "@/lib/tasks/refresh"
import { toast } from "@/lib/toast"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

/** A status younger than this is shown as it is; window focus refetches an older one. */
const PR_STALE_MS = 30_000
/** While checks run, look again now and then so the dot settles by itself. */
const PR_POLL_MS = 20_000

export function prStatusOf(
  data: PrStatusResponse | undefined
): PrStatus | null {
  return data?.status ?? null
}

/**
 * A task's pull request on GitHub. Without the app, an installation or a
 * pull request the answer is `{ status: null }` and nothing on screen changes.
 */
export function useTaskPr(taskId: string, prUrl: string | null) {
  const workspaceId = useActiveWorkspaceId()
  return useQuery({
    // The link is part of the key: a swapped or removed PR never shows the old one's status.
    queryKey: queryKeys.taskPr(workspaceId, taskId, prUrl),
    queryFn: () => fetchTaskPr(taskId, false),
    enabled: prUrl !== null && workspaceId !== null,
    staleTime: PR_STALE_MS,
    refetchOnWindowFocus: true,
    refetchInterval: (query) =>
      query.state.data?.status?.checks.some((c) => c.state === "pending") &&
      !document.hidden
        ? PR_POLL_MS
        : false,
  })
}

/** Reads GitHub again, skipping the API's cache: before a merge, or when something moved. */
export function useRefreshTaskPr() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  return async (taskId: string, prUrl: string | null) => {
    try {
      const fresh = await fetchTaskPr(taskId, true)
      // Only if the task still has that link: a swap meanwhile owns its own key.
      queryClient.setQueryData(
        queryKeys.taskPr(workspaceId, taskId, prUrl),
        fresh
      )
    } catch {
      // The status already on screen stays; the next focus refetch retries.
    }
  }
}

/**
 * "Já revisei as mudanças": the head on screen becomes the reviewed one, and
 * the status is read again so the merge unlocks. Waits for the server.
 */
export function useAcceptReviewedHead() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  const refreshStatus = useRefreshTaskPr()
  return useMutation({
    mutationFn: ({
      taskId,
      headSha,
    }: {
      taskId: string
      prUrl: string
      headSha: string
    }) => acceptReviewedHead(taskId, headSha),
    onSuccess: async ({ task }, { taskId, prUrl }) => {
      settleTask(queryClient, workspaceId, task)
      await Promise.all([
        refreshStatus(taskId, prUrl),
        refreshEventsHead(queryClient, workspaceId, taskId),
      ])
    },
    onError: (error, { taskId, prUrl }) => {
      // The PR moved again (or closed): what is on screen is out of date.
      void refreshStatus(taskId, prUrl)
      toast.error(
        isApiError(error) && error.code === "HEAD_MOVED"
          ? "O PR recebeu commits novos de novo. Veja o que mudou e revise outra vez."
          : apiErrorMessage(error, "Não foi possível registrar a revisão.")
      )
    },
  })
}

export function useWorkspaceGithub() {
  const workspaceId = useActiveWorkspaceId()
  return useQuery({
    queryKey: queryKeys.workspaceGithub(workspaceId),
    queryFn: fetchWorkspaceGithub,
    enabled: workspaceId !== null,
  })
}

export function useSetMergeMethod() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  return useMutation({
    mutationFn: (method: MergeMethod) => patchWorkspaceGithub(method),
    onSuccess: (state) => {
      queryClient.setQueryData(queryKeys.workspaceGithub(workspaceId), state)
      // Every open PR's default method follows the workspace's.
      void queryClient.invalidateQueries({
        queryKey: [...queryKeys.tasks(workspaceId), "pr"],
      })
    },
    onError: (error) =>
      toast.error(
        apiErrorMessage(error, "Não foi possível salvar o método de merge.")
      ),
  })
}

export function useUnlinkInstallation() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  return useMutation({
    mutationFn: unlinkInstallation,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.workspaceGithub(workspaceId),
      })
      void queryClient.invalidateQueries({
        queryKey: [...queryKeys.tasks(workspaceId), "pr"],
      })
      toast("GitHub desvinculado deste workspace")
    },
    onError: (error) =>
      toast.error(apiErrorMessage(error, "Não foi possível desvincular.")),
  })
}

const accountGithubOptions = queryOptions({
  queryKey: queryKeys.accountGithub,
  queryFn: fetchAccountGithub,
})

export function useAccountGithub() {
  return useQuery(accountGithubOptions)
}

export function useDisconnectGithub() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: disconnectGithub,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.accountGithub,
      })
      void queryClient.invalidateQueries({
        queryKey: queryKeys.workspaceScope,
        predicate: (query) => query.queryKey.includes("pr"),
      })
      toast("GitHub desconectado")
    },
    onError: (error) =>
      toast.error(apiErrorMessage(error, "Não foi possível desconectar.")),
  })
}

export function useAdminGithub() {
  return useQuery({
    queryKey: queryKeys.adminGithub,
    queryFn: fetchAdminGithub,
  })
}
