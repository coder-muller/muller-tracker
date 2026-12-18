import { and, eq } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"

import { actorOf, recordAudit, snapshotOf } from "../audit/record"
import { getDb } from "../db"
import { taskImages, tasks } from "../db/schema"
import { ApiError } from "../http/errors"
import { jsonBody, queryParams } from "../http/validate"
import { deleteObject } from "../images/objects"
import { buildImageKey, parseImageKey } from "../images/policy"
import { finalizeBody, taskUploadUrlBody } from "../images/schema"
import { createUploadUrl, finalizeUpload } from "../images/service"
import { requirePermission, type WorkspaceEnv } from "../workspaces/context"
import type { ProjectScope } from "../workspaces/project-scope"
import { userActor } from "./actor"
import { announceTasks } from "./announce"
import { deliveryImageKeys } from "./deliveries"
import { removeTaskImage, taskImageStore } from "./images"
import {
  assertTaskExists,
  listEvents,
  listTasksPage,
  loadTaskDetail,
  resolveProject,
  resolveTask,
} from "./queries"
import {
  addComment,
  createTask,
  invalidPrUrl,
  reviewTask,
  updateTask,
} from "./service"
import {
  DESCRIPTION_MAX,
  EVENT_BODY_MAX,
  isTaskStatus,
  normalizePrUrl,
  PRIORITIES,
  TASK_LIST_MAX_LIMIT,
  TASK_STATUSES,
  TITLE_MAX,
  TITLE_SINGLE_LINE,
  TITLE_SINGLE_LINE_MESSAGE,
  type TaskImage,
  type TaskRow,
  type TaskStatus,
} from "./shared"

const title = z
  .string()
  .trim()
  .min(1)
  .max(TITLE_MAX)
  .regex(TITLE_SINGLE_LINE, TITLE_SINGLE_LINE_MESSAGE)
const description = z.string().max(DESCRIPTION_MAX)
const priority = z.enum(PRIORITIES)
const status = z.enum(TASK_STATUSES)

const listQuery = z.object({
  /** A project id, or "all" (every project that is not archived). */
  project: z.string().min(1).max(64).default("all"),
  /** Comma separated; every status when absent. */
  status: z.string().max(100).optional(),
  cursor: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(TASK_LIST_MAX_LIMIT).optional(),
})

const eventsQuery = z.object({
  cursor: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})

const createBody = z.strictObject({
  projectId: z.string().min(1).max(64),
  title,
  description: description.optional(),
  priority: priority.optional(),
})

const updateBody = z.strictObject({
  title: title.optional(),
  description: description.optional(),
  priority: priority.optional(),
  status: status.optional(),
  /** A pasted GitHub PR link (cleaned up), "" or null to clear it. */
  prUrl: z.string().max(300).nullable().optional(),
})

/** A print to attach; `creation` marks one sent along with creating the task. */
const attachBody = finalizeBody.extend({ creation: z.boolean().optional() })

const returnBody = z.strictObject({
  comment: z.string().trim().min(1).max(EVENT_BODY_MAX),
})

const commentBody = z.strictObject({
  body: z.string().trim().min(1).max(EVENT_BODY_MAX),
})

function parseStatuses(value: string | undefined): TaskStatus[] {
  if (!value) return [...TASK_STATUSES]
  const parts = [...new Set(value.split(",").map((part) => part.trim()))]
  const known = parts.filter(isTaskStatus)
  if (known.length !== parts.length || known.length === 0) {
    throw new ApiError(400, "INVALID_INPUT", "status: unknown status")
  }
  return known
}

/** The pasted link as a canonical PR URL (or null to clear it). */
function prUrlOf(value: string | null | undefined) {
  if (value === undefined) return undefined
  if (value === null || value.trim() === "") return null
  const url = normalizePrUrl(value)
  if (!url) throw invalidPrUrl()
  return url
}

/**
 * Tasks of the signed-in workspace. Creating, editing, commenting, approving
 * and completing need no special access (every member works on tasks);
 * removing one for good needs `task.delete`.
 */
export const tasksRoutes = new Hono<WorkspaceEnv>()
  .get("/", queryParams(listQuery), async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const query = c.req.valid("query")
    const statuses = parseStatuses(query.status)
    const db = getDb()
    // A project that is not this workspace's is a 404, not an empty list.
    const project =
      query.project === "all"
        ? "all"
        : (
            await resolveProject(
              db,
              organizationId,
              query.project,
              projectScope,
              { allowArchived: true }
            )
          ).id
    return c.json(
      await listTasksPage(db, {
        organizationId,
        scope: projectScope,
        project,
        statuses,
        cursor: query.cursor,
        limit: query.limit,
      })
    )
  })

  .post("/", jsonBody(createBody), async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const body = c.req.valid("json")
    const created = await createTask({
      organizationId,
      projectId: body.projectId,
      scope: projectScope,
      title: body.title,
      description: body.description,
      priority: body.priority,
      actor: userActor(c),
    })
    announceTasks(c, organizationId, [created.projectId], [created.id], {
      counts: true,
      audit: true,
    })
    const task: TaskRow = {
      id: created.id,
      projectId: created.projectId,
      number: created.number,
      title: body.title,
      status: "todo",
      priority: body.priority ?? "none",
      imageCount: 0,
      prUrl: null,
      working: false,
      claimedByName: null,
      claimedByAvatar: null,
      claimedAt: null,
      lastSignalAt: null,
      updatedAt: new Date().toISOString(),
    }
    return c.json({ task, code: created.code }, 201)
  })

  .get("/:id", async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const { id } = await taskIdOf(
      organizationId,
      projectScope,
      c.req.param("id")
    )
    return c.json({
      task: await loadTaskDetail(organizationId, id, projectScope),
    })
  })

  .patch("/:id", jsonBody(updateBody), async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const { id, projectId } = await taskIdOf(
      organizationId,
      projectScope,
      c.req.param("id")
    )
    const body = c.req.valid("json")
    const result = await updateTask({
      organizationId,
      taskId: id,
      actor: userActor(c),
      patch: {
        title: body.title,
        description: body.description,
        priority: body.priority,
        status: body.status,
        prUrl: prUrlOf(body.prUrl),
      },
    })
    if (result.changed) {
      announceTasks(c, organizationId, [projectId], [id], {
        counts: body.status !== undefined,
        audit: true,
      })
    }
    return c.json({
      task: await loadTaskDetail(organizationId, id, projectScope),
    })
  })

  .post("/:id/approve", async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const { id, projectId } = await taskIdOf(
      organizationId,
      projectScope,
      c.req.param("id")
    )
    await reviewTask({
      organizationId,
      taskId: id,
      actor: userActor(c),
      action: "approve",
    })
    announceTasks(c, organizationId, [projectId], [id], {
      counts: true,
      audit: true,
    })
    return c.json({
      task: await loadTaskDetail(organizationId, id, projectScope),
    })
  })

  // Devolver: back to "A fazer" with the reason, which the next agent reads.
  .post("/:id/return", jsonBody(returnBody), async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const { id, projectId } = await taskIdOf(
      organizationId,
      projectScope,
      c.req.param("id")
    )
    await reviewTask({
      organizationId,
      taskId: id,
      actor: userActor(c),
      action: "return",
      comment: c.req.valid("json").comment,
    })
    announceTasks(c, organizationId, [projectId], [id], {
      counts: true,
      audit: true,
    })
    return c.json({
      task: await loadTaskDetail(organizationId, id, projectScope),
    })
  })

  .post("/:id/complete", async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const { id, projectId } = await taskIdOf(
      organizationId,
      projectScope,
      c.req.param("id")
    )
    await reviewTask({
      organizationId,
      taskId: id,
      actor: userActor(c),
      action: "complete",
    })
    announceTasks(c, organizationId, [projectId], [id], {
      counts: true,
      audit: true,
    })
    return c.json({
      task: await loadTaskDetail(organizationId, id, projectScope),
    })
  })

  .get("/:id/events", queryParams(eventsQuery), async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const { id } = await taskIdOf(
      organizationId,
      projectScope,
      c.req.param("id")
    )
    const { cursor, limit } = c.req.valid("query")
    const db = getDb()
    const [page] = await Promise.all([
      listEvents(db, { organizationId, taskId: id, cursor, limit }),
      assertTaskExists(db, organizationId, id, projectScope),
    ])
    return c.json(page)
  })

  .post("/:id/comments", jsonBody(commentBody), async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const { id, projectId } = await taskIdOf(
      organizationId,
      projectScope,
      c.req.param("id")
    )
    const { event } = await addComment({
      organizationId,
      taskId: id,
      actor: userActor(c),
      body: c.req.valid("json").body,
    })
    announceTasks(c, organizationId, [projectId], [id])
    return c.json({ event }, 201)
  })

  .post("/:id/images/upload-url", jsonBody(taskUploadUrlBody), async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const { id } = await taskIdOf(
      organizationId,
      projectScope,
      c.req.param("id")
    )
    await assertTaskExists(getDb(), organizationId, id, projectScope)
    const { contentType, size } = c.req.valid("json")
    return c.json(
      await createUploadUrl({
        userId: c.var.user.id,
        slot: "task",
        ownerId: organizationId,
        contentType,
        size,
      })
    )
  })

  .put("/:id/images", jsonBody(attachBody), async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const { id, projectId } = await taskIdOf(
      organizationId,
      projectScope,
      c.req.param("id")
    )
    const body = c.req.valid("json")
    let added: TaskImage | undefined
    await finalizeUpload(
      taskImageStore(
        {
          organizationId,
          taskId: id,
          actor: userActor(c),
          creation: body.creation === true,
        },
        (image) => {
          added = image
        }
      ),
      body.key
    )
    announceTasks(c, organizationId, [projectId], [id], { audit: true })
    return c.json({ image: added ?? null }, 201)
  })

  .delete("/:id/images/:imageId", async (c) => {
    const { organizationId, projectScope } = c.var.workspace
    const { id, projectId } = await taskIdOf(
      organizationId,
      projectScope,
      c.req.param("id")
    )
    await removeTaskImage({
      organizationId,
      taskId: id,
      actor: userActor(c),
      imageId: c.req.param("imageId"),
    })
    announceTasks(c, organizationId, [projectId], [id], { audit: true })
    return c.json({ removed: true })
  })

  // Removing a task for good (its history and prints go with it).
  .delete("/:id", async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { task: ["delete"] })
    const { organizationId, projectScope } = workspace
    const ref = await resolveTask(
      getDb(),
      organizationId,
      c.req.param("id"),
      projectScope
    )
    const keys = await getDb().transaction(async (tx) => {
      // Read before the delete: the rows go with the task, and so must the files.
      const deliveryKeys = await deliveryImageKeys(tx, ref.id)
      const images = await tx
        .select({ key: taskImages.key })
        .from(taskImages)
        .where(eq(taskImages.taskId, ref.id))
      const [removed] = await tx
        .delete(tasks)
        .where(
          and(eq(tasks.id, ref.id), eq(tasks.organizationId, organizationId))
        )
        .returning({ title: tasks.title, status: tasks.status })
      if (!removed) throw new ApiError(404, "NOT_FOUND", "Task not found")
      await recordAudit(tx, {
        organizationId,
        actor: actorOf(c),
        action: "task.delete",
        target: {
          id: ref.id,
          label: `${ref.code} ${removed.title}`.slice(0, 200),
        },
        details: { note: ref.code, projectId: ref.projectId },
        snapshot: {
          before: snapshotOf({
            id: ref.id,
            code: ref.code,
            title: removed.title,
            status: removed.status,
            images: images.length,
          }),
        },
      })
      return [...images.map((image) => image.key), ...deliveryKeys]
    })
    // Best effort: unreachable objects are harmless and the bucket's rules clean up.
    await Promise.allSettled(
      keys.flatMap((key) => {
        const parsed = parseImageKey(key)
        return parsed ? [deleteObject(buildImageKey(parsed))] : []
      })
    )
    announceTasks(c, organizationId, [ref.projectId], [ref.id], {
      counts: true,
      audit: true,
    })
    return c.json({ deleted: true })
  })

/** A task id as given, or the id behind a code like `CAL-14`, in this workspace. */
async function taskIdOf(
  organizationId: string,
  scope: ProjectScope,
  ref: string
) {
  const { id, projectId } = await resolveTask(
    getDb(),
    organizationId,
    ref,
    scope
  )
  return { id, projectId }
}
