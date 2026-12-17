import { authErrorMessage, NETWORK_ERROR } from "@/lib/auth/error-messages"

type SendResult = {
  error: { code?: string; status?: number } | null
}

/**
 * `cooldownSeconds` and `retryAfter` are the server's own wait before the next
 * code, when it said; the button falls back to the default cooldown.
 */
export type ResendOutcome =
  | { sent: true; cooldownSeconds?: number }
  | {
      sent: false
      message: string
      rateLimited: boolean
      retryAfter?: number
    }

/**
 * Shared `onResend` for the code field: report whether a new code went out
 * and, if not, why. A 429 is flagged so the button cools down instead of
 * inviting another tap.
 */
export async function runResend(
  send: () => Promise<SendResult>
): Promise<ResendOutcome> {
  try {
    const { error } = await send()

    if (!error) return { sent: true }

    return {
      sent: false,
      message: authErrorMessage(
        error,
        "Não foi possível reenviar o código. Tente novamente."
      ),
      rateLimited: error.status === 429,
    }
  } catch {
    return { sent: false, message: NETWORK_ERROR, rateLimited: false }
  }
}
