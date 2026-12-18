import { TASK_IMAGE_MAX_BYTES } from "../tasks/shared"
import {
  IMAGE_CONTENT_TYPES,
  IMAGE_MAX_BYTES,
  IMAGE_PATH_PREFIX,
  TASK_IMAGE_CONTENT_TYPES,
  type ImageContentType,
  type TaskImageContentType,
} from "./shared"

export type ImageSlot = "avatar" | "logo" | "project" | "task" | "delivery"
type ImageExtension = "webp" | "jpg" | "png"
/** Every type any slot stores; each slot accepts a subset (`SLOTS`). */
export type StoredContentType = ImageContentType | TaskImageContentType

type SlotPolicy = {
  scope: "users" | "workspaces"
  folder: string
  extensions: readonly ImageExtension[]
  maxBytes: number
}

/**
 * `{scope}/{ownerId}/{folder}/{uuid}.{ext}`: one entry per kind of image. A
 * workspace's project logos and task prints live under the workspace, so
 * deleting the workspace clears them with its prefix.
 */
const SLOTS: Record<ImageSlot, SlotPolicy> = {
  avatar: {
    scope: "users",
    folder: "avatar",
    extensions: ["webp", "jpg"],
    maxBytes: IMAGE_MAX_BYTES,
  },
  logo: {
    scope: "workspaces",
    folder: "logo",
    extensions: ["webp", "jpg"],
    maxBytes: IMAGE_MAX_BYTES,
  },
  project: {
    scope: "workspaces",
    folder: "project",
    extensions: ["webp", "jpg"],
    maxBytes: IMAGE_MAX_BYTES,
  },
  task: {
    scope: "workspaces",
    folder: "task",
    extensions: ["png", "webp", "jpg"],
    maxBytes: TASK_IMAGE_MAX_BYTES,
  },
  // The screenshots an agent sends with a delivery: the same types and size
  // as a task's prints, in their own folder so the two never mix.
  delivery: {
    scope: "workspaces",
    folder: "delivery",
    extensions: ["png", "webp", "jpg"],
    maxBytes: TASK_IMAGE_MAX_BYTES,
  },
}

const SLOT_NAMES: ImageSlot[] = [
  "avatar",
  "logo",
  "project",
  "task",
  "delivery",
]

/** The largest file a slot stores. */
export function maxBytesOf(slot: ImageSlot) {
  return SLOTS[slot].maxBytes
}

/** Whether the slot accepts files of this type. */
export function slotAcceptsType(slot: ImageSlot, contentType: string) {
  const extension = Object.entries(EXTENSION_BY_TYPE).find(
    ([type]) => type === contentType
  )?.[1]
  return extension !== undefined && SLOTS[slot].extensions.includes(extension)
}

/** One signing date per window keeps the redirect target (and its cache) stable. */
const SIGNING_WINDOW_SECONDS = 6 * 24 * 60 * 60
/** R2 allows 7 days at most. */
export const URL_EXPIRES_IN_SECONDS = 7 * 24 * 60 * 60
/** Margin so a cached redirect never outlives the signature. */
const REDIRECT_MARGIN_SECONDS = 60 * 60
export const OBJECT_CACHE_CONTROL = "private, max-age=31536000, immutable"

const TMP_PREFIX = "tmp/"
const OWNER_ID = "[a-zA-Z0-9_-]{1,128}"
const OBJECT_ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
const KEY_PATTERN = new RegExp(
  `^(users|workspaces)/(${OWNER_ID})/(avatar|logo|project|task|delivery)/(${OBJECT_ID})\\.(webp|jpg|png)$`
)

const EXTENSION_BY_TYPE: Record<StoredContentType, ImageExtension> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
}
const TYPE_BY_EXTENSION: Record<ImageExtension, StoredContentType> = {
  webp: "image/webp",
  jpg: "image/jpeg",
  png: "image/png",
}

export type ParsedImage = {
  slot: ImageSlot
  ownerId: string
  objectId: string
  extension: ImageExtension
}

export function isImageContentType(value: string): value is ImageContentType {
  return (IMAGE_CONTENT_TYPES as readonly string[]).includes(value)
}

export function isTaskImageContentType(
  value: string
): value is TaskImageContentType {
  return (TASK_IMAGE_CONTENT_TYPES as readonly string[]).includes(value)
}

export function contentTypeForExtension(extension: ImageExtension) {
  return TYPE_BY_EXTENSION[extension]
}

/** Null unless the key is a final image key of a known slot. */
export function parseImageKey(key: string): ParsedImage | null {
  const match = KEY_PATTERN.exec(key)
  if (!match) return null
  const [, scope, ownerId, folder, objectId, extension] = match
  const slot = SLOT_NAMES.find(
    (name) => SLOTS[name].scope === scope && SLOTS[name].folder === folder
  )
  if (!slot || !ownerId || !objectId) return null
  if (extension !== "webp" && extension !== "jpg" && extension !== "png") {
    return null
  }
  // A slot only holds the types it accepts (no png avatar).
  if (!SLOTS[slot].extensions.includes(extension)) return null
  return { slot, ownerId, objectId, extension }
}

export function buildImageKey(image: ParsedImage) {
  const { scope, folder } = SLOTS[image.slot]
  return `${scope}/${image.ownerId}/${folder}/${image.objectId}.${image.extension}`
}

export function buildImageUrl(image: ParsedImage) {
  return `${IMAGE_PATH_PREFIX}${buildImageKey(image)}`
}

/** Null for anything that is not an upload of ours (DiceBear, legacy https). */
export function parseImageUrl(
  value: string | null | undefined
): ParsedImage | null {
  if (!value?.startsWith(IMAGE_PATH_PREFIX)) return null
  return parseImageKey(value.slice(IMAGE_PATH_PREFIX.length))
}

export function tmpKeyFor(image: ParsedImage) {
  return `${TMP_PREFIX}${buildImageKey(image)}`
}

export function newTmpKey(input: {
  slot: ImageSlot
  ownerId: string
  contentType: StoredContentType
}) {
  return tmpKeyFor({
    slot: input.slot,
    ownerId: input.ownerId,
    objectId: crypto.randomUUID(),
    extension: EXTENSION_BY_TYPE[input.contentType],
  })
}

/** Null unless the key is a tmp key of exactly this slot and owner. */
export function parseTmpKey(
  key: string,
  slot: ImageSlot,
  ownerId: string
): ParsedImage | null {
  if (!key.startsWith(TMP_PREFIX)) return null
  const parsed = parseImageKey(key.slice(TMP_PREFIX.length))
  if (!parsed || parsed.slot !== slot || parsed.ownerId !== ownerId) {
    return null
  }
  return parsed
}

/** Everything a user owns (cleared on account deletion), final and tmp. */
export function userPrefixes(userId: string) {
  return [`users/${userId}/`, `${TMP_PREFIX}users/${userId}/`]
}

/** Everything a workspace owns (cleared on workspace deletion), final and tmp. */
export function workspacePrefixes(workspaceId: string) {
  return [
    `workspaces/${workspaceId}/`,
    `${TMP_PREFIX}workspaces/${workspaceId}/`,
  ]
}

/** Signing date of the current window and how long a redirect may be cached. */
export function signingWindow(now = Date.now()) {
  const windowMs = SIGNING_WINDOW_SECONDS * 1000
  const signingMs = Math.floor(now / windowMs) * windowMs
  const expiresMs = signingMs + URL_EXPIRES_IN_SECONDS * 1000
  const seconds = Math.floor((expiresMs - now) / 1000 - REDIRECT_MARGIN_SECONDS)
  return { signingDate: new Date(signingMs), maxAge: Math.max(0, seconds) }
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** The first bytes of a PNG, WebP ("RIFF"...."WEBP") or JPEG (FF D8 FF) file. */
export function hasImageSignature(
  bytes: Uint8Array,
  extension: ImageExtension
) {
  if (extension === "jpg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  }
  if (extension === "png") {
    return PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
  }
  const text = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to))
  return bytes.length >= 12 && text(0, 4) === "RIFF" && text(8, 12) === "WEBP"
}
