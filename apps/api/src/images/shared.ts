// Client-safe: no server imports, no env.
import {
  WORKSPACE_LOGO_SEED_PATTERN,
  workspaceLogoUrl,
} from "../workspaces/shared"

export const IMAGE_CONTENT_TYPES = ["image/webp", "image/jpeg"] as const
export type ImageContentType = (typeof IMAGE_CONTENT_TYPES)[number]

export const IMAGE_MAX_BYTES = 1024 * 1024
export const IMAGE_SIZE_PX = 512

/** Same-origin path stored in `users.image` / `workspaces.logo`. */
export const IMAGE_PATH_PREFIX = "/api/images/"

/** True for a value that points at one of our uploads (not DiceBear/legacy). */
export function isUploadedImage(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(IMAGE_PATH_PREFIX)
}

/** The seed of a logo built by `workspaceLogoUrl`, or null for anything else. */
export function diceSeedFromLogo(url: string | null | undefined) {
  if (!url) return null
  let seed: string | null
  try {
    seed = new URL(url, "https://x.invalid").searchParams.get("seed")
  } catch {
    // A malformed value is just "not ours", never a server error.
    return null
  }
  if (!seed || !WORKSPACE_LOGO_SEED_PATTERN.test(seed)) return null
  return workspaceLogoUrl(seed) === url ? seed : null
}
