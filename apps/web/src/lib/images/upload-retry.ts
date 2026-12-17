import { isApiError } from "@/lib/api"

/** Rejections that trying the same picture again cannot fix. */
const FINAL_CODES = new Set([
  "IMAGE_TYPE",
  "IMAGE_TOO_LARGE",
  "IMAGE_INVALID",
  "IMAGE_RATE_LIMITED",
  "FORBIDDEN",
])

/** Whether a failed upload deserves a "Tentar de novo" on its toast. */
export function isRetryableUpload(error: unknown) {
  if (!isApiError(error)) return true
  if (FINAL_CODES.has(error.code)) return false
  return error.status !== 401 && error.status !== 403
}
