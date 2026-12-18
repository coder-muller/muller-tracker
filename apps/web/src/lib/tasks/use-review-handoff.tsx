import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"

import { queryKeys } from "@/lib/query-keys"
import { handoffToastId, markHandoff } from "@/lib/tasks/handoff"
import { useApproveTask, useReturnTask } from "@/lib/tasks/mutations"
import { nextReviewTask } from "@/lib/tasks/next-review"
import { keepTrilhoSearch, readTrilhoSearch } from "@/lib/tasks/search"
import { taskCode, type Project, type TaskRow } from "@/lib/tasks/shared"
import { MergedGlyph } from "@/components/tasks/pr-glyphs"
import { toast } from "@/lib/toast"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

/** How long the finished task stays on screen before the detail moves on. */
const MERGED_BEAT_MS = 700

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

  /** The task's project, its code and the next task waiting for review there. */
  function context(task: TaskRow) {
    const rows =
      queryClient.getQueryData<TaskRow[]>(queryKeys.taskRows(workspaceId)) ?? []
    const projects =
      queryClient.getQueryData<Project[]>(queryKeys.projects(workspaceId)) ?? []
    const project = projects.find((item) => item.id === task.projectId)
    const code = project ? taskCode(project.key, task.number) : undefined
    const next = nextReviewTask(rows, projects, task.projectId, task.id)
    return { project, code, next }
  }

  /** On to the next task in "Para revisar", or out of the task when none is left. */
  function moveOn(project: Project, next: TaskRow | null | undefined) {
    const search = readTrilhoSearch(router.state.location.search)
    const keep = keepTrilhoSearch(search)
    if (next) {
      markHandoff(next.id)
      void router.navigate({
        to: "/projects/$key/$number",
        params: { key: project.key, number: String(next.number) },
        search: keep,
      })
    } else {
      void router.navigate({
        to: "/projects/$key",
        params: { key: project.key },
        search: keep,
        state: { reviewDone: project.id },
      })
    }
  }

  function handoff(
    task: TaskRow,
    outcome: "aprovada" | "devolvida",
    start: (code: string | undefined) => void
  ) {
    const { project, code, next } = context(task)
    start(code)
    if (!project) return

    const search = readTrilhoSearch(router.state.location.search)
    const params = { key: project.key }
    const keep = keepTrilhoSearch(search)

    moveOn(project, next)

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

  /**
   * After a merge went through. A merge is not optimistic (it waits for
   * GitHub), so the person watches the chip turn merged and the status flip
   * for a beat, and only then, if they are still on this task and it came
   * from "Para revisar", the detail moves on like any other review.
   */
  function merged(
    task: TaskRow,
    result: { number: number; url: string },
    options: { jump: boolean }
  ) {
    const { project, code, next } = context(task)
    if (options.jump && project) {
      const here = `/projects/${project.key}/${task.number}`
      window.setTimeout(() => {
        if (router.state.location.pathname === here) moveOn(project, next)
      }, MERGED_BEAT_MS)
    }
    toast.withAction(
      <span className="inline-flex items-center gap-1.5">
        <MergedGlyph className="size-3.5 shrink-0 text-pr-merged" />
        <span>
          <span className="font-mono text-[13px]">{code}</span> concluída, PR{" "}
          <span className="font-mono text-[13px]">#{result.number}</span>{" "}
          mergeado
        </span>
      </span>,
      {
        id: handoffToastId(task.id),
        duration: 8000,
        action: {
          label: "Ver no GitHub",
          onClick: () =>
            window.open(result.url, "_blank", "noopener,noreferrer"),
        },
      }
    )
  }

  return {
    approve: (task: TaskRow) =>
      handoff(task, "aprovada", (code) =>
        approveTask.mutate({ id: task.id, code })
      ),
    merged,
    /** An approval is on its way: nothing else may be decided yet. */
    approving: approveTask.isPending,
    giveBack: (task: TaskRow, comment: string) =>
      handoff(task, "devolvida", (code) =>
        returnTask.mutate({ id: task.id, comment, code })
      ),
  }
}
