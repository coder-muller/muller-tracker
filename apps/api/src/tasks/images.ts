import { and, eq, gt, sql } from "drizzle-orm"

import { getDb } from "../db"
import { taskEvents, taskImages, tasks } from "../db/schema"
import { ApiError } from "../http/errors"
import { parseImageUrl, buildImageKey } from "../images/policy"
import { releaseImage, type ImageStore } from "../images/service"
import { IMAGE_PATH_PREFIX } from "../images/shared"
import { eventRow, type Actor } from "./actor"
import type { Executor } from "../workspaces/db"
import { recordTaskAudit } from "./audit"
import { newId } from "./ids"
import { notFound, signTaskImages } from "./queries"
import { TASK_IMAGES_MAX, type TaskImage } from "./shared"

type Scope = {
  organizationId: string
  taskId: string
  actor: Actor
  /**
   * The upload belongs to the task's creation (the composer sends the prints
   * right after making the task): it counts in the "created" entry instead of
   * writing an "image_added" of its own.
   */
  creation?: boolean
}

/** How long after creating a task its prints still count as part of it. */
const CREATION_WINDOW_MS = 10 * 60_000

/**
 * Counts one more print in the task's "created" entry. False (so the caller
 * writes a regular "image_added") unless that entry is the actor's own and
 * recent: a flag cannot turn a late upload into a silent edit.
 */
async function foldIntoCreated(tx: Executor, scope: Scope): Promise<boolean> {
  if (scope.actor.type !== "user") return false
  const [created] = await tx
    .select({ id: taskEvents.id, data: taskEvents.data })
    .from(taskEvents)
    .where(
      and(
        eq(taskEvents.taskId, scope.taskId),
        eq(taskEvents.kind, "created"),
        eq(taskEvents.actorUserId, scope.actor.userId),
        gt(taskEvents.createdAt, new Date(Date.now() - CREATION_WINDOW_MS))
      )
    )
    .for("update")
  if (!created) return false
  await tx
    .update(taskEvents)
    .set({ data: { count: (created.data?.count ?? 0) + 1 } })
    .where(eq(taskEvents.id, created.id))
  return true
}

/**
 * Where a task's prints are stored. Finalizing an upload adds a row (the task
 * is locked, so the count and positions stay right) and a history entry; the
 * pixel size is read from the file because the list reserves room for it.
 */
export function taskImageStore(
  scope: Scope,
  onAdded: (image: TaskImage) => void
): ImageStore {
  return {
    slot: "task",
    ownerId: scope.organizationId,
    measure: true,
    write: (value, meta) =>
      getDb().transaction(async (tx) => {
        const parsed = parseImageUrl(value)
        if (!value || !parsed || !meta) {
          throw new ApiError(400, "IMAGE_INVALID", "Not an image of ours")
        }
        const [task] = await tx
          .select({ id: tasks.id })
          .from(tasks)
          .where(
            and(
              eq(tasks.id, scope.taskId),
              eq(tasks.organizationId, scope.organizationId)
            )
          )
          .for("update")
        if (!task) return notFound()

        const [counted] = await tx
          .select({
            count: sql<number>`count(*)::int`,
            next: sql<number>`coalesce(max(${taskImages.position}) + 1, 0)::int`,
          })
          .from(taskImages)
          .where(eq(taskImages.taskId, scope.taskId))
        const count = counted?.count ?? 0
        const next = counted?.next ?? 0
        if (count >= TASK_IMAGES_MAX) {
          throw new ApiError(
            400,
            "TOO_MANY_IMAGES",
            `A task holds up to ${TASK_IMAGES_MAX} prints`
          )
        }

        const id = newId()
        const key = buildImageKey(parsed)
        await tx.insert(taskImages).values({
          id,
          organizationId: scope.organizationId,
          taskId: scope.taskId,
          key,
          width: meta.width,
          height: meta.height,
          bytes: meta.bytes,
          position: next,
        })
        await tx
          .update(tasks)
          .set({ updatedAt: new Date() })
          .where(eq(tasks.id, scope.taskId))
        const folded = scope.creation ? await foldIntoCreated(tx, scope) : false
        if (!folded) {
          await tx.insert(taskEvents).values(
            eventRow(scope, {
              kind: "image_added",
              data: { count: count + 1 },
            })
          )
        }
        // The creation's own prints are already in "criou a tarefa".
        if (!folded) {
          await recordTaskAudit(tx, scope, "task.image_add", [])
        }
        const [signed] = await signTaskImages([
          { id, key, width: meta.width, height: meta.height },
        ])
        if (signed) onAdded(signed)
        // A new row, never a replaced value.
        return null
      }),
  }
}

/** Removes one print; its file moves to `tmp/` and the lifecycle rule clears it. */
export async function removeTaskImage(scope: Scope & { imageId: string }) {
  const key = await getDb().transaction(async (tx) => {
    await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.id, scope.taskId),
          eq(tasks.organizationId, scope.organizationId)
        )
      )
      .for("update")
    const [row] = await tx
      .delete(taskImages)
      .where(
        and(
          eq(taskImages.id, scope.imageId),
          eq(taskImages.taskId, scope.taskId),
          eq(taskImages.organizationId, scope.organizationId)
        )
      )
      .returning({ key: taskImages.key })
    if (!row) return notFound("Image")
    await tx
      .update(tasks)
      .set({ updatedAt: new Date() })
      .where(eq(tasks.id, scope.taskId))
    await tx
      .insert(taskEvents)
      .values(eventRow(scope, { kind: "image_removed" }))
    await recordTaskAudit(tx, scope, "task.image_remove", [])
    return row.key
  })
  await releaseImage(
    { slot: "task", ownerId: scope.organizationId, write: async () => null },
    `${IMAGE_PATH_PREFIX}${key}`
  )
}
