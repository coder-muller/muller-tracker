import { useQuery } from "@tanstack/react-query"
import {
  startAuthentication,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser"

import { api, unwrap, unwrapAuth } from "@/lib/api"
import { authClient } from "@/lib/auth/client"
import { isRecord } from "@/lib/is-record"
import { queryKeys } from "@/lib/query-keys"
import type { ConfirmationAction } from "@/lib/workspaces/types"

/** WebAuthn exists in this browser (false on the server and on old browsers). */
export function supportsPasskeys(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential === "function" &&
    typeof navigator !== "undefined" &&
    typeof navigator.credentials?.get === "function"
  )
}

/** The browser can offer passkeys in the autofill list of a text field. */
export async function supportsConditionalPasskeys(): Promise<boolean> {
  if (!supportsPasskeys()) return false

  try {
    const available: boolean | undefined =
      await window.PublicKeyCredential.isConditionalMediationAvailable?.()

    return available ?? false
  } catch {
    return false
  }
}

/** This device has its own authenticator (Touch ID, Windows Hello, a phone). */
export async function hasPlatformAuthenticator(): Promise<boolean> {
  if (!supportsPasskeys()) return false

  try {
    const available: boolean | undefined =
      await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.()

    return available ?? false
  } catch {
    return false
  }
}

export type PasskeyErrorKind = "cancelled" | "unsupported" | "failed"

/**
 * Codes better-auth's client puts on `{ error }` when the browser ceremony
 * ends without a credential: the person dismissed the prompt, it timed out,
 * or another ceremony replaced it. `AUTH_CANCELLED` is not here: the client
 * also uses it for non-WebAuthn throws and a failed verify request.
 */
const CANCELLED_CODES = new Set([
  "ERROR_CEREMONY_ABORTED",
  "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY",
])

const CANCELLED_NAMES = new Set(["NotAllowedError", "AbortError"])

/**
 * Sorts whatever a passkey call produced into what the screen should do:
 * `cancelled` is not an error (no message), `unsupported` hides the feature,
 * `failed` shows the short message. Takes a thrown value or the `{ error }`
 * object better-auth returns (`signIn.passkey` and `addPasskey` do not throw).
 */
export function passkeyErrorKind(error: unknown): PasskeyErrorKind {
  if (!isRecord(error)) return "failed"

  // simplewebauthn wraps the DOMException in `cause`.
  const cause = isRecord(error.cause) ? error.cause : undefined
  const names = [error.name, cause?.name]
  if (
    names.some((name) => typeof name === "string" && CANCELLED_NAMES.has(name))
  ) {
    return "cancelled"
  }
  if (names.includes("NotSupportedError")) return "unsupported"

  const code = typeof error.code === "string" ? error.code : ""
  if (CANCELLED_CODES.has(code)) return "cancelled"

  const message = typeof error.message === "string" ? error.message : ""
  if (/not supported|unsupported/i.test(message)) return "unsupported"

  return "failed"
}

/** My passkeys, newest data from the server. */
export function usePasskeys() {
  return useQuery({
    queryKey: queryKeys.passkeys,
    queryFn: () => unwrapAuth(authClient.passkey.listUserPasskeys()),
  })
}

/** A challenge fetched ahead of the tap, with the time it was issued. */
export type PasskeyChallenge = {
  options: PublicKeyCredentialRequestOptionsJSON
  fetchedAt: number
}

/** The server forgets a challenge after 5 minutes; refetch a bit before. */
const CHALLENGE_STALE_MS = 4 * 60 * 1000

export function isPasskeyChallengeStale(
  challenge: PasskeyChallenge,
  now = Date.now()
): boolean {
  return now - challenge.fetchedAt >= CHALLENGE_STALE_MS
}

/** Step one of a confirmation: ask the server for a challenge (prefetch it). */
export async function fetchPasskeyChallenge(
  action: ConfirmationAction
): Promise<PasskeyChallenge> {
  const { options } = await unwrap(
    api.api.account["passkey-challenge"].$post({ json: { action } })
  )

  return { options, fetchedAt: Date.now() }
}

/**
 * Step two, called straight from the tap: the browser prompt. Throws the
 * WebAuthn error as is; sort it with `passkeyErrorKind`.
 */
export async function promptPasskey(
  options: PublicKeyCredentialRequestOptionsJSON
): Promise<{ passkey: AuthenticationResponseJSON }> {
  const passkey = await startAuthentication({ optionsJSON: options })

  return { passkey }
}
