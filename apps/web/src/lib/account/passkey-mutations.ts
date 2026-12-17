import { useMutation, useQueryClient } from "@tanstack/react-query"

import { defaultPasskeyName } from "@/components/account/passkey-names"
import { api, unwrap, unwrapAuth } from "@/lib/api"
import { authClient } from "@/lib/auth/client"
import { passkeyErrorKind } from "@/lib/auth/passkeys"
import { queryKeys } from "@/lib/query-keys"
import type { ConfirmationProof } from "@/lib/workspaces/types"

/**
 * Step one of adding a passkey: proves it is me (the e-mailed code or an
 * existing passkey) and lets this session register one within 5 minutes.
 */
export function usePasskeyGrant() {
  return useMutation({
    mutationFn: (proof: ConfirmationProof) =>
      unwrap(api.api.account["passkey-grant"].$post({ json: proof })),
  })
}

type ErrorFields = { code?: unknown; message?: unknown }

function errorFields(error: unknown): ErrorFields {
  return typeof error === "object" && error !== null ? error : {}
}

function addFailureMessage(error: unknown): string {
  if (passkeyErrorKind(error) === "unsupported") {
    return "Este navegador ou dispositivo não permite criar passkeys."
  }

  if (errorFields(error).code === "PASSKEY_GRANT_REQUIRED") {
    return "A confirmação expirou. Confirme de novo para adicionar o passkey."
  }

  return "Não foi possível criar o passkey. Tente novamente."
}

/** An `Error` for the screen that also carries the server's `code`. */
function addFailure(error: unknown): Error & { code?: string } {
  const failure: Error & { code?: string } = new Error(
    addFailureMessage(error),
    { cause: error }
  )
  const { code } = errorFields(error)
  if (code === "PASSKEY_GRANT_REQUIRED") failure.code = code

  return failure
}

/**
 * Step two: the browser prompt, straight from the tap. Resolves `true` when
 * the passkey was created and `false` when the person dismissed the prompt
 * (not an error); anything else throws an `Error` with a message to show (and
 * `code: "PASSKEY_GRANT_REQUIRED"` when the confirmation has expired).
 */
export function useAddPasskey() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (name?: string): Promise<boolean> => {
      let result: Awaited<ReturnType<typeof authClient.passkey.addPasskey>>

      try {
        result = await authClient.passkey.addPasskey({
          name: name?.trim() || defaultPasskeyName(),
        })
      } catch (thrown) {
        if (passkeyErrorKind(thrown) === "cancelled") return false
        throw addFailure(thrown)
      }

      if (result.error) {
        if (passkeyErrorKind(result.error) === "cancelled") return false
        throw addFailure(result.error)
      }

      return true
    },
    onSuccess: async (created) => {
      if (created) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.passkeys })
      }
    },
  })
}

export function useRenamePasskey() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { id: string; name: string }) =>
      unwrapAuth(authClient.passkey.updatePasskey(input)),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.passkeys }),
  })
}

export function useDeletePasskey() {
  const queryClient = useQueryClient()

  return useMutation({
    // Confirmed like the other destructive account actions: better-auth's own
    // delete route is closed on the server.
    mutationFn: ({ id, proof }: { id: string; proof: ConfirmationProof }) =>
      unwrap(
        api.api.account.passkeys[":id"].$delete({
          param: { id },
          json: proof,
        })
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.passkeys }),
  })
}
