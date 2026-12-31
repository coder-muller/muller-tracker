import { and, desc, eq, sql } from "drizzle-orm"

import { getDb } from "../db"
import { taskEvents, taskImages, tasks } from "../db/schema"
import { ApiError } from "../http/errors"
import { deleteImages } from "../images/cleanup"
import { parseImageUrl, buildImageKey } from "../images/policy"
import type { ImageStore } from "../images/service"
import { eventRow, type Actor } from "./actor"
import type { Executor } from "../workspaces/db"
import { recordTaskAudit } from "./audit"
import { newId } from "./ids"
import { notFound } from "./queries"
import { TASK_IMAGES_MAX } from "./shared"

type Scope = {
  organizationId: string
  taskId: string
  actor: Actor
  /**
   * The upload belongs to the task's creation (the composer sends the prints
   * right after making the task): it may count in the "created" entry instead
   * of writing an "image_added" of its own (see `foldIntoCreated`). Only the
   * history folds: the audit log always records the upload.
   */
  creation?: boolean
}

/**
 * Counts one more print in the task's "created" entry. False (so the caller
 * writes a regular "image_added") unless that entry is still the task's latest
 * and is this person's own: once anything else happened, or someone else
 * uploads, the print is news. The task row is locked by the caller, so
 * parallel uploads of one batch take turns.
 */
async function foldIntoCreated(tx: Executor, scope: Scope): Promise<boolean> {
  if (scope.actor.type !== "user") return false
  const [latest] = await tx
    .select({
      id: taskEvents.id,
      kind: taskEvents.kind,
      actorType: taskEvents.actorType,
      actorUserId: taskEvents.actorUserId,
      data: taskEvents.data,
    })
    .from(taskEvents)
    .where(eq(taskEvents.taskId, scope.taskId))
    .orderBy(desc(taskEvents.id))
    .limit(1)
  if (
    !latest ||
    latest.kind !== "created" ||
    latest.actorType !== "user" ||
    latest.actorUserId !== scope.actor.userId
  ) {
    return false
  }
  await tx
    .update(taskEvents)
    .set({ data: { count: (latest.data?.count ?? 0) + 1 } })
    .where(eq(taskEvents.id, latest.id))
  return true
}

type AddedImage = { id: string; key: string; width: number; height: number }

/**
 * Where a task's prints are stored. Finalizing an upload adds a row (the task
 * is locked, so the count and positions stay right) and a history entry; the
 * pixel size is read from the file because the list reserves room for it.
 */
export function taskImageStore(
  scope: Scope,
  onAdded: (image: AddedImage) => void
): ImageStore {
  return {
    slot: "task",
    ownerId: scope.organizationId,
    measure: true,
    write: (value, settle, meta) =>
      getDb().transaction(async (tx) => {
        const parsed = parseImageUrl(value)
        if (!parsed) {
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

        const key = buildImageKey(parsed)
        const [saved] = await tx
          .select()
          .from(taskImages)
          .where(eq(taskImages.key, key))
        if (saved && saved.taskId !== scope.taskId) return notFound("Image")
        if (saved) {
          // Asked again after a lost answer: the print is there once.
          onAdded(saved)
          return settle(tx, null)
        }
        if (!meta) return notFound("Image")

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
        await recordTaskAudit(tx, scope, "task.image_add", [], { count: 1 })
        onAdded({ id, key, width: meta.width, height: meta.height })
        // A new row, never a replaced value.
        return settle(tx, null)
      }),
  }
}

/** Removes one print and its file. */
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
  await deleteImages([key])
}
