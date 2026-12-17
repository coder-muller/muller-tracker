// Client-safe: no server imports, no env.
export const IMAGE_CONTENT_TYPES = ["image/webp", "image/jpeg"] as const
export type ImageContentType = (typeof IMAGE_CONTENT_TYPES)[number]

/** Prints attached to a task also accept png, and may be much larger. */
export const TASK_IMAGE_CONTENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const
export type TaskImageContentType = (typeof TASK_IMAGE_CONTENT_TYPES)[number]

export const IMAGE_MAX_BYTES = 1024 * 1024
export const IMAGE_SIZE_PX = 512

/** Same-origin path stored in `users.image` / `workspaces.logo`. */
export const IMAGE_PATH_PREFIX = "/api/images/"

/** True for a value that points at one of our uploads (not a legacy address). */
export function isUploadedImage(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(IMAGE_PATH_PREFIX)
}
