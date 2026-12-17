import { APIError } from "better-auth/api"

const IMAGE_URL_MAX_LENGTH = 2048

/** Images render in `<img>` under a CSP that allows https; nothing else is kept. */
export function isValidImageUrl(value: string) {
  if (value.length > IMAGE_URL_MAX_LENGTH) return false
  try {
    return new URL(value).protocol === "https:"
  } catch {
    return false
  }
}

/**
 * The `image` a user row may store: null for "no photo" ("" counts as that)
 * or a short https URL. Anything else throws INVALID_IMAGE.
 */
function normalizeUserImage(image: unknown): string | null {
  if (image === null || image === "") return null
  if (typeof image !== "string" || !isValidImageUrl(image)) {
    throw APIError.from("BAD_REQUEST", {
      code: "INVALID_IMAGE",
      message: "The image must be an https URL",
    })
  }
  return image
}

/**
 * Checks the `image` of any user write (sign-up, update, a future OAuth or
 * OTP sign-up), as a database hook so no route can skip it. Returns the row
 * to write when the image needs normalizing.
 */
export function checkUserImage<T extends Record<string, unknown>>(
  user: T
): { data: Omit<T, "image"> & { image: string | null } } | undefined {
  if (!("image" in user) || user.image === undefined) return undefined
  const image = normalizeUserImage(user.image)
  return image === user.image ? undefined : { data: { ...user, image } }
}
