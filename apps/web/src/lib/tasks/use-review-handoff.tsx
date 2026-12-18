import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"

import { queryKeys } from "@/lib/query-keys"
import { handoffToastId, markHandoff } from "@/lib/tasks/handoff"
import { useApproveTask, useReturnTask } from "@/lib/tasks/mutations"
import { nextReviewTask } from "@/lib/tasks/next-review"
import { readTrilhoSearch } from "@/lib/tasks/search"
import { taskCode, type Project, type TaskRow } from "@/lib/tasks/shared"
import { serializeStatuses } from "@/lib/tasks/view"
import { toast } from "@/lib/toast"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** The project whose review queue the person just emptied. */
    reviewDone?: string
  }
}

/**
 * Approve or send back, and move on: the detail goes to the next task in
 * "Para revisar" of the same project, or leaves the task when none is left.
 * It navigates at once (the rows are already in the cache) and the toast keeps
 * the finished task one click away. Everything is read from the cache when the
 * button is pressed, so pressing it again right away starts from what the
 * first press left behind.
 */
export function useReviewHandoff() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  const router = useRouter()
  const approveTask = useApproveTask()
  const returnTask = useReturnTask()

  function handoff(
    task: TaskRow,
    outcome: "aprovada" | "devolvida",
    start: (code: string | undefined) => void
  ) {
    const rows =
      queryClient.getQueryData<TaskRow[]>(queryKeys.taskRows(workspaceId)) ?? []
    const projects =
      queryClient.getQueryData<Project[]>(queryKeys.projects(workspaceId)) ?? []
    const project = projects.find((item) => item.id === task.projectId)
    const code = project ? taskCode(project.key, task.number) : undefined

    const next = nextReviewTask(rows, projects, task.projectId, task.id)
    start(code)
    if (!project) return

    const search = readTrilhoSearch(router.state.location.search)
    const params = { key: project.key }
    const keep = {
      status: serializeStatuses(search.statuses),
      all: search.all ? (true as const) : undefined,
    }

    if (next) {
      markHandoff(next.id)
      void router.navigate({
        to: "/projects/$key/$number",
        params: { ...params, number: String(next.number) },
        search: keep,
      })
    } else {
      void router.navigate({
        to: "/projects/$key",
        params,
        search: keep,
        state: { reviewDone: project.id },
      })
    }

    toast(
      <span>
        <span className="font-mono text-[13px]">{code}</span> {outcome}
      </span>,
      {
        id: handoffToastId(task.id),
        duration: 6000,
        action: {
          label: "Abrir",
          onClick: () => {
            markHandoff(task.id)
            void router.navigate({
              to: "/projects/$key/$number",
              params: { ...params, number: String(task.number) },
              search: keep,
            })
          },
        },
      }
    )
  }

  return {
    approve: (task: TaskRow) =>
      handoff(task, "aprovada", (code) =>
        approveTask.mutate({ id: task.id, code })
      ),
    giveBack: (task: TaskRow, comment: string) =>
      handoff(task, "devolvida", (code) =>
        returnTask.mutate({ id: task.id, comment, code })
      ),
  }
}
