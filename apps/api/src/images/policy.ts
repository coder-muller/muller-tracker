import {
  IMAGE_PATH_PREFIX,
  type ImageContentType,
  IMAGE_CONTENT_TYPES,
} from "./shared"

export type ImageSlot = "avatar" | "logo"
type ImageExtension = "webp" | "jpg"

/** `{scope}/{ownerId}/{folder}/{uuid}.{ext}`: one entry per kind of image. */
const SLOTS = {
  avatar: { scope: "users", folder: "avatar" },
  logo: { scope: "workspaces", folder: "logo" },
} as const satisfies Record<ImageSlot, { scope: string; folder: string }>

const SLOT_NAMES: ImageSlot[] = ["avatar", "logo"]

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
  `^(users|workspaces)/(${OWNER_ID})/(avatar|logo)/(${OBJECT_ID})\\.(webp|jpg)$`
)

const EXTENSION_BY_TYPE: Record<ImageContentType, ImageExtension> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
}
const TYPE_BY_EXTENSION: Record<ImageExtension, ImageContentType> = {
  webp: "image/webp",
  jpg: "image/jpeg",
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
  if (extension !== "webp" && extension !== "jpg") return null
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
  contentType: ImageContentType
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

/** The first bytes of a WebP ("RIFF"...."WEBP") or JPEG (FF D8 FF) file. */
export function hasImageSignature(
  bytes: Uint8Array,
  extension: ImageExtension
) {
  if (extension === "jpg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  }
  const text = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to))
  return bytes.length >= 12 && text(0, 4) === "RIFF" && text(8, 12) === "WEBP"
}
