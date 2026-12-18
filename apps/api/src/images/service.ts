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
  OBJECT_CACHE_CONTROL,
  parseImageUrl,
  parseTmpKey,
  signingWindow,
  tmpKeyFor,
  URL_EXPIRES_IN_SECONDS,
  type ImageSlot,
  type ParsedImage,
  type StoredContentType,
} from "./policy"
import {
  copyObject,
  createPresignedGetUrl,
  createPresignedPutUrl,
  deleteObject,
  headObject,
  readObjectHead,
} from "./objects"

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

/**
 * Whose image it is and how to write it. `write` runs the row update (and
 * any audit entry) in one transaction holding a lock on the row, and returns
 * the value it replaced.
 */
export type ImageStore = {
  slot: ImageSlot
  ownerId: string
  /** Read the pixel size while finalizing and hand it to `write` as `meta`. */
  measure?: boolean
  write: (value: string | null, meta?: ImageMeta) => Promise<string | null>
}

/** A signed GET for a stored image, stable inside one signing window. */
export async function signedImageUrl(image: ParsedImage) {
  const { signingDate, maxAge } = signingWindow()
  const url = await createPresignedGetUrl({
    key: buildImageKey(image),
    signingDate,
    expiresIn: URL_EXPIRES_IN_SECONDS,
  })
  return { url, maxAge }
}

function storageFailed(): never {
  throw new ApiError(
    502,
    "IMAGE_STORAGE_FAILED",
    "The image storage did not answer; try again"
  )
}

/** Best effort: whatever is left behind is cleaned by the lifecycle rule. */
async function tryDelete(key: string) {
  try {
    await deleteObject(key)
  } catch (error) {
    console.error("[images] could not delete an object", error)
  }
}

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
  try {
    const url = await createPresignedPutUrl({
      key,
      contentType: input.contentType,
      contentLength: input.size,
    })
    return { url, key }
  } catch (error) {
    console.error("[images] could not sign an upload", error)
    return storageFailed()
  }
}

/**
 * Moves the replaced upload back to `tmp/`: the lifecycle rule removes it
 * after a day, and until then finalizing that tmp key undoes the change.
 * Null when there is nothing of ours to move (DiceBear, legacy URL, null).
 */
async function moveToTmp(
  store: ImageStore,
  previous: string | null,
  value: string | null
) {
  const image = parseImageUrl(previous)
  if (
    !image ||
    previous === value ||
    image.slot !== store.slot ||
    image.ownerId !== store.ownerId
  ) {
    return null
  }

  const finalKey = buildImageKey(image)
  const tmpKey = tmpKeyFor(image)
  try {
    await copyObject(finalKey, tmpKey)
    await deleteObject(finalKey)
    return tmpKey
  } catch (error) {
    console.error("[images] could not move an image to tmp", error)
    return null
  }
}

/** Dice and removal: writes a value that needs no upload. */
export async function replaceValue(store: ImageStore, value: string | null) {
  const previous = await store.write(value)
  return { previousKey: await moveToTmp(store, previous, value) }
}

/**
 * Checks an uploaded (or restorable tmp) object and copies it to its final
 * key. The tmp object stays: the caller removes it once the row points at the
 * copy (`finalizeUpload`), or leaves it to the lifecycle rule.
 */
export async function promoteUpload(
  target: { slot: ImageSlot; ownerId: string; measure?: boolean },
  tmpKey: string
) {
  const parsed = parseTmpKey(tmpKey, target.slot, target.ownerId)
  if (!parsed) {
    throw new ApiError(400, "IMAGE_INVALID", "Not an upload of yours")
  }

  const object = await headObject(tmpKey).catch((error: unknown) => {
    console.error("[images] could not read an object", error)
    return storageFailed()
  })
  if (!object) {
    throw new ApiError(404, "IMAGE_NOT_FOUND", "The file was not uploaded")
  }

  const reject = async (code: string, message: string) => {
    await tryDelete(tmpKey)
    return new ApiError(400, code, message)
  }

  if (object.contentLength <= 0) {
    throw await reject("IMAGE_INVALID", "The file is empty")
  }
  const maxBytes = maxBytesOf(target.slot)
  if (object.contentLength > maxBytes) {
    throw await reject(
      "IMAGE_TOO_LARGE",
      `The image is over ${megabytes(maxBytes)}`
    )
  }
  const contentType = contentTypeForExtension(parsed.extension)
  if (object.contentType !== contentType) {
    throw await reject("IMAGE_TYPE", "The file type does not match")
  }

  const head = await readObjectHead(tmpKey).catch((error: unknown) => {
    console.error("[images] could not read an object", error)
    return storageFailed()
  })
  if (!hasImageSignature(head, parsed.extension)) {
    throw await reject("IMAGE_INVALID", "The file is not a valid image")
  }

  let meta: ImageMeta | undefined
  if (target.measure) {
    const bytes = await readObjectHead(tmpKey, MEASURE_BYTES).catch(
      (error: unknown) => {
        console.error("[images] could not read an object", error)
        return storageFailed()
      }
    )
    const size = imageSize(bytes, parsed.extension)
    if (!size) throw await reject("IMAGE_INVALID", "The image has no size")
    meta = { bytes: object.contentLength, ...size }
  }

  const finalKey = buildImageKey(parsed)
  try {
    await copyObject(tmpKey, finalKey, {
      contentType,
      cacheControl: OBJECT_CACHE_CONTROL,
    })
  } catch (error) {
    console.error("[images] could not promote an image", error)
    return storageFailed()
  }
  return { parsed, finalKey, meta }
}

/** Removes promoted copies a failed write left behind (best effort). */
export async function discardPromoted(keys: readonly string[]) {
  await Promise.all(keys.map(tryDelete))
}

/** Drops the tmp object of an upload that is now attached (best effort). */
export const dropTmp = tryDelete

/**
 * Checks an uploaded (or restorable tmp) object, promotes it to its final
 * key and points the row at it.
 */
export async function finalizeUpload(store: ImageStore, tmpKey: string) {
  const { parsed, finalKey, meta } = await promoteUpload(
    { slot: store.slot, ownerId: store.ownerId, measure: store.measure },
    tmpKey
  )

  const image = buildImageUrl(parsed)
  let previous: string | null
  try {
    previous = await store.write(image, meta)
  } catch (error) {
    // The row never pointed at the copy, so nothing references it.
    await tryDelete(finalKey)
    throw error
  }

  await tryDelete(tmpKey)
  return { image, previousKey: await moveToTmp(store, previous, image) }
}

/**
 * Moves an image the row no longer points at back to `tmp/` (the lifecycle
 * rule removes it after a day). Best effort; null when there is nothing of
 * ours to move.
 */
export function releaseImage(store: ImageStore, value: string | null) {
  return moveToTmp(store, value, null)
}
