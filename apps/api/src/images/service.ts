import { getDb } from "../db"
import { ApiError } from "../http/errors"
import { lockBucket, recordSends, sendTimes } from "../send-events"
import { imageSize } from "./dimensions"
import {
  buildImageKey,
  buildImageUrl,
  contentTypeForExtension,
  hasImageSignature,
  maxBytesOf,
  newTmpKey,
  slotAcceptsType,
  parseImageUrl,
  parseTmpKey,
  tmpKeyFor,
  type ImageSlot,
  type StoredContentType,
} from "./policy"
import {
  bringOver,
  createUploadTicket,
  fileIdOf,
  headObject,
  keepObject,
  moveObject,
  readObject,
  type Executor,
} from "./objects"
import { deleteOldObjects } from "./r2"

/** What finalizing learned about the file, for stores that keep it (task prints). */
type ImageMeta = { bytes: number; width: number; height: number }

/** Enough of a JPEG for its frame header, which can follow a large EXIF block. */
const MEASURE_BYTES = 256 * 1024

const megabytes = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`

/** Upload URLs per user and slot per hour: far past honest use. */
const UPLOAD_URLS_PER_HOUR = 30
/** Prints on tasks come in batches (a paste of several screenshots). */
const TASK_UPLOAD_URLS_PER_HOUR = 200
const HOUR_MS = 60 * 60 * 1000

/** Enough for the PNG, WebP and JPEG signatures. */
const SIGNATURE_BYTES = 16

/**
 * Whose image it is and how to write it. `write` runs the row update (and
 * any audit entry) in one transaction holding a lock on the row, and ends it
 * with `settle`, given the value it replaced: the files change keys with the
 * row or not at all.
 */
export type ImageStore = {
  slot: ImageSlot
  ownerId: string
  /** Read the pixel size while finalizing and hand it to `write` as `meta`. */
  measure?: boolean
  /** `meta` is not there when an earlier call already saved this image. */
  write: <T>(
    value: string | null,
    settle: (tx: Executor, previous: string | null) => Promise<T>,
    meta?: ImageMeta
  ) => Promise<T>
}

export function storageFailed(error: unknown): never {
  console.error("[images] the storage failed", error)
  throw new ApiError(
    502,
    "IMAGE_STORAGE_FAILED",
    "The image storage did not answer; try again"
  )
}

const notUploaded = () =>
  new ApiError(404, "IMAGE_NOT_FOUND", "The file was not uploaded")

export async function createUploadUrl(input: {
  userId: string
  slot: ImageSlot
  ownerId: string
  contentType: StoredContentType
  size: number
}) {
  if (!slotAcceptsType(input.slot, input.contentType)) {
    throw new ApiError(400, "IMAGE_TYPE", "That image type is not accepted")
  }
  if (input.size > maxBytesOf(input.slot)) {
    throw new ApiError(
      400,
      "IMAGE_TOO_LARGE",
      `The image is over ${megabytes(maxBytesOf(input.slot))}`
    )
  }
  const bucket = `image-upload:${input.slot}:${input.userId}`
  const perHour =
    input.slot === "task" || input.slot === "delivery"
      ? TASK_UPLOAD_URLS_PER_HOUR
      : UPLOAD_URLS_PER_HOUR
  const now = new Date()

  await getDb().transaction(async (tx) => {
    await lockBucket(tx, bucket)
    const recent = await sendTimes(
      tx,
      bucket,
      new Date(now.getTime() - HOUR_MS)
    )
    const first = recent[0]
    if (first && recent.length >= perHour) {
      throw new ApiError(
        429,
        "IMAGE_RATE_LIMITED",
        "Too many uploads; try again later",
        {
          retryAfter: Math.max(
            1,
            Math.ceil((first.getTime() + HOUR_MS - now.getTime()) / 1000)
          ),
        }
      )
    }
    await recordSends(tx, bucket, now)
  })

  const key = newTmpKey(input)
  const ticket = await createUploadTicket({
    key,
    contentType: input.contentType,
    contentLength: input.size,
  }).catch(storageFailed)
  return { ...ticket, key }
}

/**
 * Writes the value and, with it, gives the upload its final key and the
 * replaced one its tmp key back: for a day, finalizing that key undoes the
 * change. Answers it, or null when there is nothing of ours to put back
 * (DiceBear, legacy URL, null).
 */
async function change(
  store: ImageStore,
  value: string | null,
  place?: (tx: Executor) => Promise<void>,
  meta?: ImageMeta
) {
  const replaced = await store.write(
    value,
    async (tx, previous) => {
      await place?.(tx)
      const image = parseImageUrl(previous)
      if (
        !image ||
        previous === value ||
        image.slot !== store.slot ||
        image.ownerId !== store.ownerId
      ) {
        return null
      }
      const key = buildImageKey(image)
      const tmpKey = tmpKeyFor(image)
      return { key, tmpKey, isMoved: await moveObject(tx, key, tmpKey) }
    },
    meta
  )
  if (!replaced) return null

  const { key, tmpKey } = replaced
  let canUndo = replaced.isMoved
  try {
    canUndo ||= (await bringOver(key, tmpKey)) !== null
    // A copied image is in the old bucket too, and must leave both.
    await deleteOldObjects(key)
  } catch (error) {
    console.error("[images] could not clear the old bucket", error)
  }
  return canUndo ? tmpKey : null
}

/** Dice and removal: writes a value that needs no upload. */
export async function replaceValue(store: ImageStore, value: string | null) {
  return { previousKey: await change(store, value) }
}

/**
 * Checks an uploaded (or restorable tmp) object and makes it permanent, still
 * under its tmp key: `moveObject` gives it the final one in the transaction of
 * its row. What is refused, or never gets a row, goes by itself.
 */
export async function prepareUpload(
  target: { slot: ImageSlot; ownerId: string; measure?: boolean },
  tmpKey: string
): Promise<ImageMeta | undefined> {
  const parsed = parseTmpKey(tmpKey, target.slot, target.ownerId)
  if (!parsed) {
    throw new ApiError(400, "IMAGE_INVALID", "Not an upload of yours")
  }
  const object = await headObject(tmpKey).catch(storageFailed)
  if (!object) throw notUploaded()
  const maxBytes = maxBytesOf(target.slot)
  if (object.contentLength > maxBytes) {
    throw new ApiError(
      400,
      "IMAGE_TOO_LARGE",
      `The image is over ${megabytes(maxBytes)}`
    )
  }
  if (object.contentType !== contentTypeForExtension(parsed.extension)) {
    throw new ApiError(400, "IMAGE_TYPE", "The file type does not match")
  }

  const head = await readObject(
    tmpKey,
    target.measure ? MEASURE_BYTES : SIGNATURE_BYTES
  ).catch(storageFailed)
  if (!head) throw notUploaded()
  if (!hasImageSignature(head, parsed.extension)) {
    throw new ApiError(400, "IMAGE_INVALID", "The file is not a valid image")
  }
  const size = target.measure ? imageSize(head, parsed.extension) : undefined
  if (size === null) {
    throw new ApiError(400, "IMAGE_INVALID", "The image has no size")
  }

  if (!(await keepObject(tmpKey).catch(storageFailed))) throw notUploaded()
  return size && { bytes: object.contentLength, ...size }
}

/**
 * Checks an uploaded (or restorable tmp) object, makes it permanent and points
 * the row at it. Repeating it after a lost answer changes nothing.
 */
export async function finalizeUpload(store: ImageStore, tmpKey: string) {
  const parsed = parseTmpKey(tmpKey, store.slot, store.ownerId)
  if (!parsed) {
    throw new ApiError(400, "IMAGE_INVALID", "Not an upload of yours")
  }

  const finalKey = buildImageKey(parsed)
  const isSaved = (await fileIdOf(finalKey)) !== null
  const meta = isSaved ? undefined : await prepareUpload(store, tmpKey)

  const image = buildImageUrl(parsed)
  const previousKey = await change(
    store,
    image,
    async (tx) => {
      if (!(await moveObject(tx, tmpKey, finalKey))) throw notUploaded()
    },
    meta
  )
  return { image, previousKey }
}
