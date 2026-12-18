import { useMutation, useQueryClient } from "@tanstack/react-query"

import { apiErrorMessage } from "@/lib/api"
import { useSessionUser } from "@/lib/auth/use-session-user"
import { queryKeys } from "@/lib/query-keys"
import {
  approveTask,
  archiveProject,
  completeTask,
  createProject,
  createTask,
  patchProject,
  patchTask,
  postComment,
  returnTask,
  type TaskPatch,
} from "@/lib/tasks/api"
import {
  dropEvent,
  patchTaskNow,
  prependEvent,
  removeRow,
  restoreTask,
  settleTask,
  snapshotTask,
  upsertRow,
  type TaskSnapshot,
} from "@/lib/tasks/cache"
import { handoffToastId } from "@/lib/tasks/handoff"
import { markSeen } from "@/lib/tasks/local"
import { refreshEventsHead } from "@/lib/tasks/refresh"
import type { TaskDetail, TaskPriority, TaskRow } from "@/lib/tasks/shared"
import type { Mark } from "@/components/workspaces/workspace-mark"
import { toast } from "@/lib/toast"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

/**
 * Writes that show their result at once and give it back if the server says
 * no. The signals of this tab's own writes are ignored by realtime, so each
 * mutation also reads what only the server knows (the history entry it wrote).
 */

/** What the list and the detail show while a status change is on its way. */
function statusPatch(status: TaskDetail["status"]): Partial<TaskDetail> {
  return status === "doing"
    ? { status }
    : {
        status,
        working: false,
        claimedByName: null,
        claimedByAvatar: null,
        claim: null,
      }
}

type Context = { snapshot: TaskSnapshot }

/** `code`: the task's code when the person is no longer looking at it, so a failure can name it. */
function useTaskWrite<
  V extends { id: string; code?: string | undefined },
>(options: {
  mutationFn: (variables: V) => Promise<TaskDetail>
  optimistic: (variables: V) => Partial<TaskDetail>
  failure: string
  /** After the server saved it, for what only this write knows to refresh. */
  saved?: (context: {
    queryClient: ReturnType<typeof useQueryClient>
    workspaceId: string | null
    variables: V
  }) => void
}) {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()

  return useMutation<TaskDetail, Error, V, Context>({
    mutationFn: options.mutationFn,
    onMutate: async (variables) => {
      await queryClient.cancelQueries({
        queryKey: queryKeys.taskDetail(workspaceId, variables.id),
      })
      const snapshot = snapshotTask(queryClient, workspaceId, variables.id)
      patchTaskNow(
        queryClient,
        workspaceId,
        variables.id,
        options.optimistic(variables)
      )
      return { snapshot }
    },
    onError: (error, variables, context) => {
      if (context) {
        restoreTask(queryClient, workspaceId, variables.id, context.snapshot)
      }
      // The task is back where it was: "aprovada" is no longer true.
      toast.dismiss(handoffToastId(variables.id))
      const message = apiErrorMessage(error, options.failure)
      toast.error(
        variables.code && message ? `${variables.code}: ${message}` : message
      )
    },
    onSuccess: async (detail, variables) => {
      options.saved?.({ queryClient, workspaceId, variables })
      settleTask(queryClient, workspaceId, detail)
      await refreshEventsHead(queryClient, workspaceId, detail.id)
      // What I just did is not news to me.
      if (detail.latestEvent) markSeen(detail.id, detail.latestEvent.id)
    },
  })
}

/** Title, description, priority, status or the PR link. */
export function useUpdateTask() {
  return useTaskWrite<{ id: string; patch: TaskPatch }>({
    mutationFn: ({ id, patch }) => patchTask(id, patch),
    optimistic: ({ patch }) => ({
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.description !== undefined
        ? { description: patch.description }
        : {}),
      ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
      ...(patch.prUrl !== undefined ? { prUrl: patch.prUrl } : {}),
      ...(patch.status !== undefined ? statusPatch(patch.status) : {}),
    }),
    failure: "Não foi possível salvar a mudança. Tente novamente.",
    // A swapped or removed PR leaves no status, footer or "Abrir PR" of the old one behind.
    saved: ({ queryClient, workspaceId, variables }) => {
      if (variables.patch.prUrl === undefined) return
      queryClient.removeQueries({
        queryKey: queryKeys.taskPrs(workspaceId, variables.id),
        predicate: (query) => query.queryKey.at(-1) !== variables.patch.prUrl,
      })
    },
  })
}

export function useApproveTask() {
  return useTaskWrite<{ id: string; code?: string | undefined }>({
    mutationFn: ({ id }) => approveTask(id),
    optimistic: () => statusPatch("approved"),
    failure: "Não foi possível aprovar a tarefa. Tente novamente.",
  })
}

export function useCompleteTask() {
  return useTaskWrite<{ id: string }>({
    mutationFn: ({ id }) => completeTask(id),
    optimistic: () => statusPatch("done"),
    failure: "Não foi possível concluir a tarefa. Tente novamente.",
  })
}

/** Devolver: back to "A fazer", with the comment the next agent will read. */
export function useReturnTask() {
  return useTaskWrite<{
    id: string
    comment: string
    code?: string | undefined
  }>({
    mutationFn: ({ id, comment }) => returnTask(id, comment),
    optimistic: () => statusPatch("todo"),
    failure: "Não foi possível devolver a tarefa. Tente novamente.",
  })
}

/** A comment shows on top of the history at once and is replaced by the real one. */
export function useAddComment() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  const user = useSessionUser()

  return useMutation<unknown, Error, { id: string; body: string }, string>({
    mutationFn: ({ id, body }) => postComment(id, body),
    onMutate: ({ id, body }) => {
      const tempId = `tmp-${crypto.randomUUID()}`
      prependEvent(queryClient, workspaceId, id, {
        id: tempId,
        actorType: "user",
        actorName: user?.name ?? "Você",
        kind: "comment",
        actorAvatar: null,
        actorClient: null,
        body,
        data: null,
        createdAt: new Date().toISOString(),
      })
      return tempId
    },
    onError: (error, { id }, tempId) => {
      if (tempId) dropEvent(queryClient, workspaceId, id, tempId)
      toast.error(
        apiErrorMessage(error, "Não foi possível enviar o comentário.")
      )
    },
    onSuccess: async (_event, { id }) => {
      await refreshEventsHead(queryClient, workspaceId, id)
      await queryClient.invalidateQueries({
        queryKey: queryKeys.taskDetail(workspaceId, id),
      })
    },
  })
}

/** What a new task shows in the list before the server has numbered it. */
function temporaryRow(input: {
  projectId: string
  title: string
  priority: TaskPriority
  imageCount: number
}): TaskRow {
  return {
    id: `tmp-${crypto.randomUUID()}`,
    projectId: input.projectId,
    number: 0,
    title: input.title,
    status: "todo",
    priority: input.priority,
    imageCount: input.imageCount,
    prUrl: null,
    working: false,
    claimedByName: null,
    claimedByAvatar: null,
    updatedAt: new Date().toISOString(),
  }
}

export function useCreateTask() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()

  return useMutation<
    { task: TaskRow; code: string },
    Error,
    {
      projectId: string
      title: string
      description: string
      priority: TaskPriority
      imageCount: number
    },
    TaskRow
  >({
    mutationFn: ({ projectId, title, description, priority }) =>
      createTask({
        projectId,
        title,
        ...(description ? { description } : {}),
        priority,
      }),
    onMutate: (input) => {
      const row = temporaryRow(input)
      upsertRow(queryClient, workspaceId, row)
      return row
    },
    onError: (error, _input, row) => {
      if (row) removeRow(queryClient, workspaceId, row.id)
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível criar a tarefa. Tente novamente."
        )
      )
    },
    onSuccess: ({ task }, input, row) => {
      if (row) removeRow(queryClient, workspaceId, row.id)
      // The prints are still on their way: the row already counts them.
      upsertRow(queryClient, workspaceId, {
        ...task,
        imageCount: Math.max(task.imageCount, input.imageCount),
      })
    },
  })
}

export function useCreateProject() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  return useMutation({
    mutationFn: createProject,
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.projects(workspaceId),
      }),
  })
}

export function useUpdateProject() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  return useMutation({
    mutationFn: ({
      id,
      ...patch
    }: {
      id: string
      name?: string
      mark?: Mark
    }) => patchProject(id, patch),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.projects(workspaceId),
      }),
  })
}

export function useArchiveProject() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  return useMutation({
    mutationFn: (id: string) => archiveProject(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.projects(workspaceId),
      })
      await queryClient.invalidateQueries({
        queryKey: queryKeys.taskRows(workspaceId),
      })
    },
  })
}
