import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm"

import { getDb } from "../db"
import {
  taskDeliveries,
  taskDeliveryImages,
  taskDeliveryUploads,
  taskEvents,
  tasks,
} from "../db/schema"
import { ApiError } from "../http/errors"
import {
  buildImageKey,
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
  /** The upload id the agent passed: the pending upload this image consumes. */
  uploadId: string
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

function alreadyAttached(id: string) {
  return new ApiError(
    409,
    "IMAGE_ALREADY_ATTACHED",
    `Image ${id.slice(0, 80)} is already attached to a delivery (an id works once). Call upload_delivery_image again, PUT the file and pass the new id.`
  )
}

/** What the agent can act on when the file it sent was refused. */
function refusedUpload(id: string, error: ApiError) {
  switch (error.code) {
    case "IMAGE_NOT_FOUND":
      return new ApiError(
        404,
        "IMAGE_NOT_FOUND",
        `Image ${id} was not uploaded (or the URL expired). PUT the file to the URL from upload_delivery_image within 5 minutes, then pass its id.`
      )
    case "IMAGE_TYPE":
      return new ApiError(
        400,
        "IMAGE_TYPE",
        `Image ${id} was sent with a Content-Type that is not the one you declared. Call upload_delivery_image again and PUT the file with exactly that Content-Type (for example image/png).`
      )
    case "IMAGE_INVALID":
      return new ApiError(
        400,
        "IMAGE_INVALID",
        `Image ${id} is not a valid PNG, JPEG or WebP (it is empty, damaged or has no size). Upload the real image file again with upload_delivery_image.`
      )
    case "IMAGE_TOO_LARGE":
      return new ApiError(
        400,
        "IMAGE_TOO_LARGE",
        `Image ${id} is over the 10 MB limit. Shrink or crop it and upload it again with upload_delivery_image.`
      )
    default:
      return error
  }
}

/**
 * Checks each upload (it was issued to this agent key for this task, has not
 * been attached, was PUT with the signed URL and is a real image of the
 * allowed type and size) and moves it to its final key. Run before the
 * transaction: it talks to R2. Whoever calls it discards the result with
 * `discardPrepared` when the write that follows fails.
 */
export async function prepareDeliveryImages(
  scope: { organizationId: string; taskId: string; actor: AgentActor },
  refs: readonly DeliveryImageRef[]
): Promise<PreparedImage[]> {
  const prepared: PreparedImage[] = []
  try {
    const seen = new Set<string>()
    // One after the other: the first failure stops the rest, and leaves little to clean.
    for (const ref of refs) {
      const match = UPLOAD_ID.exec(ref.id)
      if (!match?.[1] || !match[2]) throw invalidUpload(ref.id)
      if (seen.has(ref.id)) {
        throw new ApiError(
          400,
          "IMAGE_INVALID",
          `Image ${ref.id} is listed twice. Pass each id once, each with its own caption.`
        )
      }
      seen.add(ref.id)
      const extension =
        match[2] === "jpg" || match[2] === "png" ? match[2] : "webp"
      const image = {
        slot: "delivery",
        ownerId: scope.organizationId,
        objectId: match[1],
        extension,
      } as const
      // oxlint-disable-next-line eslint/no-await-in-loop
      const [pending] = await getDb()
        .select({
          actorKeyId: taskDeliveryUploads.actorKeyId,
          taskId: taskDeliveryUploads.taskId,
        })
        .from(taskDeliveryUploads)
        .where(
          and(
            eq(taskDeliveryUploads.id, ref.id),
            eq(taskDeliveryUploads.organizationId, scope.organizationId)
          )
        )
      if (!pending) {
        // oxlint-disable-next-line eslint/no-await-in-loop
        const [used] = await getDb()
          .select({ id: taskDeliveryImages.id })
          .from(taskDeliveryImages)
          .where(eq(taskDeliveryImages.key, buildImageKey(image)))
          .limit(1)
        if (used) throw alreadyAttached(ref.id)
        throw new ApiError(
          404,
          "IMAGE_NOT_FOUND",
          `Image ${ref.id} was not uploaded (no slot was issued for it). Call upload_delivery_image for this task, PUT the file to the URL, then pass its id.`
        )
      }
      if (
        pending.taskId !== scope.taskId ||
        pending.actorKeyId !== scope.actor.keyId
      ) {
        throw new ApiError(
          400,
          "IMAGE_INVALID",
          `Image ${ref.id} was not issued to you for this task. Call upload_delivery_image for this task and use the id it returns.`
        )
      }
      // oxlint-disable-next-line eslint/no-await-in-loop
      const promoted = await promoteUpload(
        { slot: "delivery", ownerId: scope.organizationId, measure: true },
        tmpKeyFor(image)
      ).catch((error: unknown) => {
        throw error instanceof ApiError ? refusedUpload(ref.id, error) : error
      })
      if (!promoted.meta) throw invalidUpload(ref.id)
      prepared.push({
        uploadId: ref.id,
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

/**
 * Removes the final copies of uploads that never got a row (best effort). A
 * key some row already uses is never touched: a call that lost a race for the
 * same id must not delete what the winner attached.
 */
export async function discardPrepared(images: readonly PreparedImage[]) {
  if (images.length === 0) return
  const keys = images.map((image) => image.key)
  const used = await getDb()
    .select({ key: taskDeliveryImages.key })
    .from(taskDeliveryImages)
    .where(inArray(taskDeliveryImages.key, keys))
    .catch(() => null)
  // If the check itself fails, keep the files: the lifecycle rule has no
  // reach over final keys, but a stray copy costs less than a lost screenshot.
  if (!used) return
  const inUse = new Set(used.map((row) => row.key))
  await discardPromoted(keys.filter((key) => !inUse.has(key)))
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
    // The app clock, after the status change was stamped: attach compares them.
    createdAt: new Date(),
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
  await insertImages(tx, scope, id, 0, content.images)
  return { id, round }
}

function isUniqueViolation(error: unknown): boolean {
  const cause: unknown =
    error && typeof error === "object" && "cause" in error ? error.cause : error
  return (
    cause !== null &&
    typeof cause === "object" &&
    "code" in cause &&
    cause.code === "23505"
  )
}

/**
 * Consumes the pending uploads (an id works once; a second call with the same
 * id finds nothing left, after waiting for the first to commit) and writes the rows.
 */
async function insertImages(
  tx: Executor,
  scope: { organizationId: string; taskId: string; actor: AgentActor },
  deliveryId: string,
  from: number,
  images: readonly PreparedImage[]
) {
  if (images.length === 0) return
  const consumed = await tx
    .delete(taskDeliveryUploads)
    .where(
      and(
        inArray(
          taskDeliveryUploads.id,
          images.map((image) => image.uploadId)
        ),
        eq(taskDeliveryUploads.organizationId, scope.organizationId),
        eq(taskDeliveryUploads.taskId, scope.taskId),
        eq(taskDeliveryUploads.actorKeyId, scope.actor.keyId)
      )
    )
    .returning({ id: taskDeliveryUploads.id })
  if (consumed.length !== images.length) {
    const left = new Set(consumed.map((row) => row.id))
    throw alreadyAttached(
      images.find((image) => !left.has(image.uploadId))?.uploadId ?? ""
    )
  }
  try {
    await tx.insert(taskDeliveryImages).values(
      images.map((image, index) => ({
        id: newId(),
        organizationId: scope.organizationId,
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
  } catch (error) {
    if (isUniqueViolation(error))
      throw alreadyAttached(images[0]?.uploadId ?? "")
    throw error
  }
}

/** Issued slots nobody used for a day are forgotten (their tmp files expire on their own). */
export async function recordUploadSlot(input: {
  organizationId: string
  taskId: string
  actor: AgentActor
  id: string
  key: string
}) {
  const db = getDb()
  await db
    .delete(taskDeliveryUploads)
    .where(
      and(
        eq(taskDeliveryUploads.taskId, input.taskId),
        lt(taskDeliveryUploads.createdAt, new Date(Date.now() - 86_400_000))
      )
    )
  await db.insert(taskDeliveryUploads).values({
    id: input.id,
    organizationId: input.organizationId,
    taskId: input.taskId,
    actorKeyId: input.actor.keyId,
    key: input.key,
  })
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
      .select({ status: tasks.status, statusChangedAt: tasks.statusChangedAt })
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
        createdAt: taskDeliveries.createdAt,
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
    // A delivery older than the move into review belongs to an earlier round.
    if (delivery.createdAt < task.statusChangedAt) {
      throw new ApiError(
        409,
        "NO_DELIVERY",
        "The current review has no delivery of its own (the latest one is from an earlier round), so there is nothing to add screenshots to. Use comment to talk to the reviewer."
      )
    }
    if (delivery.actorKeyId !== input.actor.keyId) {
      throw new ApiError(
        409,
        "NOT_YOURS",
        "That delivery was sent by another agent, so you cannot add to it. Use comment to tell the reviewer anything you want to add."
      )
    }
    if (delivery.count + input.images.length > DELIVERY_IMAGES_MAX) {
      throw new ApiError(
        400,
        "TOO_MANY_IMAGES",
        `A delivery holds up to ${DELIVERY_IMAGES_MAX} screenshots and this one already has ${delivery.count}.`
      )
    }
    await insertImages(tx, input, delivery.id, delivery.next, input.images)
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
