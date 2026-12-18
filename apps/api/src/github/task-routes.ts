import { and, eq } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"

import { getDb } from "../db"
import { tasks } from "../db/schema"
import { ApiError } from "../http/errors"
import { jsonBody, queryParams } from "../http/validate"
import { userActor } from "../tasks/actor"
import { announceTasks } from "../tasks/announce"
import { loadTaskDetail, resolveTask } from "../tasks/queries"
import { completeMergedTask } from "../tasks/service"
import { canApprove, canComplete, STATUS_LABEL } from "../tasks/shared"
import { requirePermission, type WorkspaceEnv } from "../workspaces/context"
import { canGrant, type PermissionMap } from "../workspaces/shared"
import { readConnection } from "./connection"
import { mergePullRequest } from "./merge"
import { MERGE_METHODS, type PrStatusResponse } from "./shared"
import { loadPr, parsePrUrl, toPrStatus } from "./status"

const MERGE: PermissionMap = { task: ["merge"] }

const statusQuery = z.object({
  /** "1" skips the ~30s cache. */
  fresh: z.enum(["0", "1"]).optional(),
})

const mergeBody = z.strictObject({
  // A commit id; GitHub checks it against the pull request itself.
  expectedHeadSha: z.string().min(7).max(64).regex(/^\S+$/),
  method: z.enum(MERGE_METHODS).optional(),
  approve: z.boolean(),
})

async function taskPr(organizationId: string, taskId: string) {
  const [row] = await getDb()
    .select({
      status: tasks.status,
      prUrl: tasks.prUrl,
      reviewHeadSha: tasks.reviewHeadSha,
    })
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.organizationId, organizationId)))
    .limit(1)
  if (!row) throw new ApiError(404, "NOT_FOUND", "Task not found")
  return row
}

/** A task's pull request on GitHub (mounted under /api/workspaces/tasks, after the workspace is resolved). */
export const githubTaskRoutes = new Hono<WorkspaceEnv>()
  // Hidden project or other workspace: the task is simply not found.
  .get("/:id/pull-request", queryParams(statusQuery), async (c) => {
    const { organizationId, projectScope, permissions } = c.var.workspace
    const ref = await resolveTask(
      getDb(),
      organizationId,
      c.req.param("id"),
      projectScope
    )
    const task = await taskPr(organizationId, ref.id)
    const pr = parsePrUrl(task.prUrl)
    if (!pr) {
      const none: PrStatusResponse = { status: null, reason: "no_pr" }
      return c.json(none)
    }
    const loaded = await loadPr(organizationId, pr, {
      fresh: c.req.valid("query").fresh === "1",
    })
    if (!loaded.ok) {
      const none: PrStatusResponse = { status: null, reason: loaded.reason }
      return c.json(none)
    }
    const connection = await readConnection(c.var.user.id)
    const found: PrStatusResponse = {
      status: toPrStatus(loaded.data, {
        workspaceMethod: loaded.installation.mergeMethod,
        reviewedSha: task.reviewHeadSha,
        connected: connection !== null,
        canMerge: canGrant(permissions, MERGE),
      }),
    }
    return c.json(found)
  })

  // Aprovar (if asked) + fazer merge no GitHub com o token da pessoa + concluir.
  .post("/:id/merge", jsonBody(mergeBody), async (c) => {
    const workspace = c.var.workspace
    const { organizationId, projectScope } = workspace
    const ref = await resolveTask(
      getDb(),
      organizationId,
      c.req.param("id"),
      projectScope
    )
    requirePermission(workspace, MERGE)
    const body = c.req.valid("json")
    const task = await taskPr(organizationId, ref.id)
    if (canApprove(task.status) ? !body.approve : !canComplete(task.status)) {
      throw new ApiError(
        409,
        "INVALID_STATUS",
        canApprove(task.status)
          ? 'The task is "Para revisar": merge with approve to approve it too'
          : `The task is "${STATUS_LABEL[task.status]}": only a task "Para revisar" or "Aprovado" can be merged`
      )
    }
    const merged = await mergePullRequest({
      organizationId,
      userId: c.var.user.id,
      prUrl: task.prUrl,
      reviewedSha: task.reviewHeadSha,
      request: body,
    })
    await completeMergedTask({
      organizationId,
      taskId: ref.id,
      actor: userActor(c),
      approve: body.approve,
      merge: merged,
    })
    announceTasks(c, organizationId, [ref.projectId], [ref.id], {
      counts: true,
      audit: true,
    })
    return c.json({
      task: await loadTaskDetail(organizationId, ref.id, projectScope),
      merge: {
        method: merged.method,
        sha: merged.sha,
        number: merged.number,
        url: merged.url,
      },
    })
  })
