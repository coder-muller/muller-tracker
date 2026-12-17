import { useCallback, useEffect, useRef, useState } from "react"
import { WebAuthnAbortService } from "@simplewebauthn/browser"

import { useFinishSignInOrReload } from "@/components/auth/use-finish-sign-in"
import { authClient } from "@/lib/auth/client"
import {
  passkeyErrorKind,
  supportsConditionalPasskeys,
  supportsPasskeys,
} from "@/lib/auth/passkeys"

export const PASSKEY_SIGN_IN_ERROR =
  "Não foi possível entrar com o passkey. Tente de novo ou use a senha."

export type PasskeyOutcome = "signed-in" | "cancelled" | "failed"

/**
 * The explicit sign-in (a button): opens the browser prompt, finishes like
 * every other method on success. Cancelling is `"cancelled"`, never an error.
 * Leaving the step ends a prompt that is still open.
 */
export function usePasskeySignIn() {
  const finish = useFinishSignInOrReload()
  const [pending, setPending] = useState(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      WebAuthnAbortService.cancelCeremony()
    }
  }, [])

  const signIn = useCallback(async (): Promise<PasskeyOutcome> => {
    // A pending autofill ceremony must not also finish while this one runs.
    WebAuthnAbortService.cancelCeremony()
    setPending(true)
    let outcome: PasskeyOutcome = "failed"

    try {
      const { error } = await authClient.signIn.passkey()
      outcome = error
        ? passkeyErrorKind(error) === "cancelled"
          ? "cancelled"
          : "failed"
        : "signed-in"
    } catch (error) {
      outcome = passkeyErrorKind(error) === "cancelled" ? "cancelled" : "failed"
    }

    // Outside the try: a failed navigation is not a failed sign-in. The
    // spinner stays until the destination has loaded.
    if (outcome === "signed-in") {
      await finish()
      return outcome
    }

    if (mounted.current) setPending(false)
    return outcome
  }, [finish])

  return { pending, signIn }
}

/**
 * Passkeys in the browser's autofill list of the email field (conditional
 * UI). Waits quietly for a pick; any other ceremony replaces it, so the
 * caller asks for `rearm()` once that one is over.
 */
export function usePasskeyAutofill() {
  const finish = useFinishSignInOrReload()
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (!supportsPasskeys()) return undefined
    let active = true

    void supportsConditionalPasskeys().then(async (available) => {
      if (!available || !active) return

      try {
        const { error } = await authClient.signIn.passkey({ autoFill: true })
        if (!active || error) return
      } catch {
        return
      }

      await finish()
    })

    return () => {
      active = false
      WebAuthnAbortService.cancelCeremony()
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `round` restarts the wait after another ceremony took its place
  }, [finish, round])

  return useCallback(() => setRound((n) => n + 1), [])
}
