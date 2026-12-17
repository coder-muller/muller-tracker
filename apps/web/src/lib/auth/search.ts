import { safeNext } from "@/lib/auth/safe-next"

const MAX_EMAIL_LENGTH = 254

export type AuthSearch = { email?: string; next?: string }

/**
 * Search params shared by the auth pages. Anything invalid is dropped, never
 * an error page: `next` must be a safe same-origin path, `email` only
 * prefills a field. Hand-written rather than Zod because the layout route's
 * config lives in the entry chunk.
 */
export function validateAuthSearch(
  search: Record<string, unknown>
): AuthSearch {
  const email =
    typeof search.email === "string" ? search.email.trim() : undefined

  return {
    email: email && email.length <= MAX_EMAIL_LENGTH ? email : undefined,
    next: safeNext(search.next) ?? undefined,
  }
}
