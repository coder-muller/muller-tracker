import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { MergeMethod, PrStatus, PrStatusResponse } from "api/github-shared"

import { isApiError } from "@/lib/api"
import { mergeTask } from "@/lib/github/api"
import { mergeFailure } from "@/lib/github/failure"
import { useRefreshTaskPr } from "@/lib/github/queries"
import { queryKeys } from "@/lib/query-keys"
import { settleTask } from "@/lib/tasks/cache"
import { markSeen } from "@/lib/tasks/local"
import { refreshEventsHead } from "@/lib/tasks/refresh"
import type { TaskRow } from "@/lib/tasks/shared"
import { useReviewHandoff } from "@/lib/tasks/use-review-handoff"
import { toast } from "@/lib/toast"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

/**
 * Merge the task's pull request with the person's own GitHub token and
 * finish the task. It waits for GitHub (nothing is optimistic): on success
 * the chip turns merged and the status flips from the server's answer; on a
 * refusal the toast carries GitHub's own words and a way to open the PR.
 */
export function useMergeReview({
  onReconnect,
}: {
  /** The token is gone: ask the person to connect GitHub again. */
  onReconnect: () => void
}) {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  const handoff = useReviewHandoff()
  const refreshStatus = useRefreshTaskPr()

  const mutation = useMutation({
    mutationFn: ({
      task,
      status,
      method,
      approve,
    }: {
      task: TaskRow
      status: PrStatus
      method: MergeMethod | null
      approve: boolean
    }) =>
      mergeTask(task.id, {
        // Always the head on screen: GitHub refuses if it moved.
        expectedHeadSha: status.headSha,
        approve,
        ...(method && method !== status.defaultMethod ? { method } : {}),
      }),
    onSuccess: async (result, { task }) => {
      queryClient.setQueryData<PrStatusResponse>(
        queryKeys.taskPr(workspaceId, task.id, task.prUrl),
        (data) =>
          data?.status
            ? { status: { ...data.status, state: "merged", blockers: [] } }
            : data
      )
      settleTask(queryClient, workspaceId, result.task)
      if (result.task.latestEvent) markSeen(task.id, result.task.latestEvent.id)
      try {
        await refreshEventsHead(queryClient, workspaceId, task.id)
      } catch {
        // The merge is done; the history catches up on the next refresh.
      }
    },
  })

  /** Resolves true when the merge went through. */
  async function merge(input: {
    task: TaskRow
    status: PrStatus
    method: MergeMethod | null
    approve: boolean
  }): Promise<boolean> {
    let result: Awaited<ReturnType<typeof mutation.mutateAsync>>
    try {
      result = await mutation.mutateAsync(input)
    } catch (error) {
      const failure = isApiError(error)
        ? mergeFailure(error.code, error.message)
        : mergeFailure("", "")
      if (failure.refresh) void refreshStatus(input.task.id, input.task.prUrl)
      if (failure.reconnect) onReconnect()
      toast.withAction(failure.message, {
        kind: "error",
        ...(failure.openPr
          ? {
              action: {
                label: "Abrir PR",
                onClick: () =>
                  window.open(
                    input.status.url,
                    "_blank",
                    "noopener,noreferrer"
                  ),
              },
            }
          : {}),
      })
      return false
    }
    // Outside the try: a client error here is not GitHub refusing a merge that went through.
    handoff.merged(input.task, result.merge, { jump: input.approve })
    return true
  }

  return { merge, pending: mutation.isPending }
}
