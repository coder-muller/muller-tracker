import { and, asc, desc, eq, sql } from "drizzle-orm"

import { getDb } from "../db"
import {
  taskDeliveries,
  taskDeliveryImages,
  taskEvents,
  tasks,
} from "../db/schema"
import { ApiError } from "../http/errors"
import {
  contentTypeForExtension,
  parseImageKey,
  tmpKeyFor,
} from "../images/policy"
import {
  discardPromoted,
  dropTmp,
  promoteUpload,
  signedImageUrl,
} from "../images/service"
import type { Executor } from "../workspaces/db"
import type { Actor } from "./actor"
import { recordTaskAudit } from "./audit"
import { newId } from "./ids"
import { iso, notFound } from "./db-helpers"
import {
  DELIVERY_IMAGES_MAX,
  type DeliveryImage,
  type EarlierDelivery,
  type WireDelivery,
} from "./shared"

type AgentActor = Extract<Actor, { type: "agent" }>

/** An image the agent attached: the id the upload tool gave it, and what it shows. */
export type DeliveryImageRef = { id: string; caption: string }

/** An upload already checked and moved to its final key, ready for a row. */
export type PreparedImage = {
  key: string
  contentType: string
  bytes: number
  width: number
  height: number
  caption: string
}

/** What a delivery holds besides who sent it and when. */
export type DeliveryContent = {
  summary: string
  verified: string[]
  notVerified: string[]
  notes: string | null
  images: PreparedImage[]
}

const UPLOAD_ID =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(png|jpg|webp)$/

/** The id an upload is known by: its tmp key without the folders (`{uuid}.{ext}`). */
export function deliveryUploadId(tmpKey: string) {
  return tmpKey.slice(tmpKey.lastIndexOf("/") + 1)
}

function invalidUpload(id: string) {
  return new ApiError(
    400,
    "IMAGE_INVALID",
    `"${id.slice(0, 80)}" is not an image id from upload_delivery_image. Upload the file again and pass the id it returns.`
  )
}

/**
 * Checks each upload (it must have been PUT with the signed URL, be a real
 * image of the allowed type and size) and moves it to its final key. Run before
 * the transaction: it talks to R2. Whoever calls it discards the result with
 * `discardPrepared` when the write that follows fails.
 */
export async function prepareDeliveryImages(
  organizationId: string,
  refs: readonly DeliveryImageRef[]
): Promise<PreparedImage[]> {
  const prepared: PreparedImage[] = []
  try {
    // One after the other: the first failure stops the rest, and leaves little to clean.
    for (const ref of refs) {
      const match = UPLOAD_ID.exec(ref.id)
      if (!match?.[1] || !match[2]) throw invalidUpload(ref.id)
      const extension =
        match[2] === "jpg" || match[2] === "png" ? match[2] : "webp"
      const tmpKey = tmpKeyFor({
        slot: "delivery",
        ownerId: organizationId,
        objectId: match[1],
        extension,
      })
      // oxlint-disable-next-line eslint/no-await-in-loop
      const promoted = await promoteUpload(
        { slot: "delivery", ownerId: organizationId, measure: true },
        tmpKey
      ).catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "IMAGE_NOT_FOUND") {
          throw new ApiError(
            404,
            "IMAGE_NOT_FOUND",
            `Image ${ref.id} was not uploaded (or was already attached). PUT the file to the URL from upload_delivery_image, then pass its id.`
          )
        }
        throw error
      })
      if (!promoted.meta) throw invalidUpload(ref.id)
      prepared.push({
        key: promoted.finalKey,
        contentType: contentTypeForExtension(extension),
        bytes: promoted.meta.bytes,
        width: promoted.meta.width,
        height: promoted.meta.height,
        caption: ref.caption,
      })
    }
  } catch (error) {
    await discardPrepared(prepared)
    throw error
  }
  return prepared
}

/** Removes the final copies of uploads that never got a row (best effort). */
export function discardPrepared(images: readonly PreparedImage[]) {
  return discardPromoted(images.map((image) => image.key))
}

/** Once the rows exist the tmp objects have nothing left to do. */
export async function releasePreparedTmp(
  organizationId: string,
  images: readonly PreparedImage[]
) {
  await Promise.all(
    images.flatMap((image) => {
      const parsed = parseImageKey(image.key)
      return parsed
        ? [
            dropTmp(
              tmpKeyFor({
                slot: "delivery",
                ownerId: organizationId,
                objectId: parsed.objectId,
                extension: parsed.extension,
              })
            ),
          ]
        : []
    })
  )
}

/** Writes a delivery and its images: the next round of the task, in the caller's transaction. */
export async function insertDelivery(
  tx: Executor,
  scope: { organizationId: string; taskId: string; actor: AgentActor },
  content: DeliveryContent
) {
  const [last] = await tx
    .select({
      round: sql<number>`coalesce(max(${taskDeliveries.round}), 0)::int`,
    })
    .from(taskDeliveries)
    .where(eq(taskDeliveries.taskId, scope.taskId))
  const round = (last?.round ?? 0) + 1
  const id = newId()
  await tx.insert(taskDeliveries).values({
    id,
    organizationId: scope.organizationId,
    taskId: scope.taskId,
    round,
    actorKeyId: scope.actor.keyId,
    actorName: scope.actor.name,
    actorAvatar: scope.actor.avatar,
    actorClient: scope.actor.client,
    summary: content.summary,
    verified: content.verified,
    notVerified: content.notVerified,
    notes: content.notes,
  })
  await insertImages(tx, scope.organizationId, id, 0, content.images)
  return { id, round }
}

async function insertImages(
  tx: Executor,
  organizationId: string,
  deliveryId: string,
  from: number,
  images: readonly PreparedImage[]
) {
  if (images.length === 0) return
  await tx.insert(taskDeliveryImages).values(
    images.map((image, index) => ({
      id: newId(),
      organizationId,
      deliveryId,
      key: image.key,
      contentType: image.contentType,
      bytes: image.bytes,
      width: image.width,
      height: image.height,
      caption: image.caption,
      position: from + index,
    }))
  )
}

/**
 * Adds screenshots to the newest delivery afterwards: only while the task is
 * in review and that delivery came from this same agent key. The task row is
 * locked, so two calls take turns and the limit holds.
 */
export async function attachDeliveryImages(input: {
  organizationId: string
  taskId: string
  actor: AgentActor
  images: PreparedImage[]
}) {
  return getDb().transaction(async (tx) => {
    const [task] = await tx
      .select({ status: tasks.status })
      .from(tasks)
      .where(
        and(
          eq(tasks.id, input.taskId),
          eq(tasks.organizationId, input.organizationId)
        )
      )
      .for("update")
    if (!task) return notFound()
    if (task.status !== "review") {
      throw new ApiError(
        409,
        "INVALID_STATUS",
        'Screenshots can only be added to a delivery while the task is "Para revisar". Read it with get_task to see where it stands.'
      )
    }
    const [latest] = await tx
      .select({
        id: taskDeliveries.id,
        round: taskDeliveries.round,
        actorKeyId: taskDeliveries.actorKeyId,
      })
      .from(taskDeliveries)
      .where(eq(taskDeliveries.taskId, input.taskId))
      .orderBy(desc(taskDeliveries.round))
      .limit(1)
    const [counted] = latest
      ? await tx
          .select({
            count: sql<number>`count(*)::int`,
            next: sql<number>`coalesce(max(${taskDeliveryImages.position}) + 1, 0)::int`,
          })
          .from(taskDeliveryImages)
          .where(eq(taskDeliveryImages.deliveryId, latest.id))
      : []
    const delivery = latest && {
      ...latest,
      count: counted?.count ?? 0,
      next: counted?.next ?? 0,
    }
    if (!delivery) {
      throw new ApiError(
        409,
        "NO_DELIVERY",
        "This task has no delivery to add screenshots to. Submit it with submit_for_review first."
      )
    }
    if (delivery.actorKeyId !== input.actor.keyId) {
      throw new ApiError(
        409,
        "NOT_YOURS",
        "That delivery was sent by another agent, so you cannot add to it."
      )
    }
    if (delivery.count + input.images.length > DELIVERY_IMAGES_MAX) {
      throw new ApiError(
        400,
        "TOO_MANY_IMAGES",
        `A delivery holds up to ${DELIVERY_IMAGES_MAX} screenshots and this one already has ${delivery.count}.`
      )
    }
    await insertImages(
      tx,
      input.organizationId,
      delivery.id,
      delivery.next,
      input.images
    )
    await tx
      .update(tasks)
      .set({ updatedAt: new Date() })
      .where(eq(tasks.id, input.taskId))
    await recordTaskAudit(
      tx,
      {
        organizationId: input.organizationId,
        taskId: input.taskId,
        actor: input.actor,
      },
      "task.delivery_image_add",
      [],
      { count: input.images.length }
    )
    return {
      round: delivery.round,
      total: delivery.count + input.images.length,
    }
  })
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

async function signDeliveryImages(
  rows: readonly {
    id: string
    key: string
    width: number
    height: number
    caption: string
  }[]
): Promise<DeliveryImage[]> {
  return Promise.all(
    rows.map(async (row) => {
      const parsed = parseImageKey(row.key)
      const url = parsed ? (await signedImageUrl(parsed)).url : ""
      return {
        id: row.id,
        url,
        width: row.width,
        height: row.height,
        caption: row.caption,
      }
    })
  )
}

/**
 * The newest delivery of a task, and the rounds before it with how each was
 * answered: the first "return" comment after a round is that round's answer.
 * Callers have already checked that the person may see the task.
 */
export async function loadDeliveries(
  executor: Executor,
  taskId: string
): Promise<{ delivery: WireDelivery | null; earlier: EarlierDelivery[] }> {
  const rows = await executor
    .select({
      id: taskDeliveries.id,
      round: taskDeliveries.round,
      actorName: taskDeliveries.actorName,
      actorAvatar: taskDeliveries.actorAvatar,
      actorClient: taskDeliveries.actorClient,
      summary: taskDeliveries.summary,
      verified: taskDeliveries.verified,
      notVerified: taskDeliveries.notVerified,
      notes: taskDeliveries.notes,
      createdAt: iso(taskDeliveries.createdAt),
    })
    .from(taskDeliveries)
    .where(eq(taskDeliveries.taskId, taskId))
    .orderBy(asc(taskDeliveries.round))
  const latest = rows.at(-1)
  if (!latest) return { delivery: null, earlier: [] }
  const before = rows.slice(0, -1)

  const [images, returns] = await Promise.all([
    executor
      .select({
        id: taskDeliveryImages.id,
        key: taskDeliveryImages.key,
        width: taskDeliveryImages.width,
        height: taskDeliveryImages.height,
        caption: taskDeliveryImages.caption,
      })
      .from(taskDeliveryImages)
      .where(eq(taskDeliveryImages.deliveryId, latest.id))
      .orderBy(asc(taskDeliveryImages.position)),
    before.length === 0
      ? Promise.resolve([])
      : executor
          .select({
            body: taskEvents.body,
            createdAt: iso(taskEvents.createdAt),
          })
          .from(taskEvents)
          .where(
            and(
              eq(taskEvents.taskId, taskId),
              eq(taskEvents.kind, "status"),
              sql`${taskEvents.data} ->> 'returned' = 'true'`
            )
          )
          .orderBy(asc(taskEvents.id)),
  ])

  return {
    delivery: {
      id: latest.id,
      round: latest.round,
      agentName: latest.actorName,
      agentAvatar: latest.actorAvatar ?? null,
      agentClient: latest.actorClient ?? null,
      createdAt: latest.createdAt,
      summary: latest.summary,
      verified: latest.verified,
      notVerified: latest.notVerified,
      notes: latest.notes,
      images: await signDeliveryImages(images),
    },
    earlier: before.map((row, index) => {
      // The return that answers a round falls between it and the next round.
      const next = rows[index + 1]
      const answer = returns.find(
        (event) =>
          event.createdAt >= row.createdAt &&
          (!next || event.createdAt <= next.createdAt)
      )
      return {
        id: row.id,
        round: row.round,
        agentName: row.actorName,
        createdAt: row.createdAt,
        returnComment: answer?.body ?? null,
        returnedAt: answer?.createdAt ?? null,
      }
    }),
  }
}

/** The final keys of every delivery image of a task (to remove the files with it). */
export async function deliveryImageKeys(executor: Executor, taskId: string) {
  const rows = await executor
    .select({ key: taskDeliveryImages.key })
    .from(taskDeliveryImages)
    .innerJoin(
      taskDeliveries,
      eq(taskDeliveries.id, taskDeliveryImages.deliveryId)
    )
    .where(eq(taskDeliveries.taskId, taskId))
  return rows.map((row) => row.key)
}
