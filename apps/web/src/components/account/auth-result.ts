import { isApiError } from "@/lib/api"

type AuthResult = { error: { code?: string; status?: number } | null }

/**
 * The account hooks throw an `ApiError`; the shared code field and resend
 * helper speak `{ error }`. This bridges the two without swallowing a
 * dropped connection (it stays a thrown error, shown as a network message).
 */
export async function toAuthResult(
  request: Promise<unknown>
): Promise<AuthResult> {
  try {
    await request
    return { error: null }
  } catch (failure) {
    if (isApiError(failure) && failure.code !== "NETWORK") {
      return { error: { code: failure.code, status: failure.status } }
    }
    throw failure
  }
}
