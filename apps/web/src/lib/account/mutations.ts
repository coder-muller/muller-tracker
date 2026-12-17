import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"

import { api, unwrap, unwrapAuth } from "@/lib/api"
import { authClient } from "@/lib/auth/lazy-client"
import { invalidateSession } from "@/lib/auth/session"
import { uploadPhoto, removePhoto, restorePhoto } from "@/lib/account/photo"
import type { ImageOps } from "@/lib/images/image-ops"
import type { ImageChange } from "@/lib/images/upload-image"
import { queryKeys } from "@/lib/query-keys"
import type {
  AccountDeletionStep,
  ConfirmationAction,
  ConfirmationProof,
} from "@/lib/workspaces/types"

/** Drops everything cached for the person who just left and goes to sign-in. */
function useLeaveAccount() {
  const queryClient = useQueryClient()
  const router = useRouter()

  return async () => {
    invalidateSession()
    // Stop what the old user still has in flight before it answers 403.
    await queryClient.cancelQueries()
    await router.navigate({ to: "/sign-in", replace: true })
    // Only now: while the old screen was mounted, clearing would make its
    // observers fetch again, as nobody.
    queryClient.clear()
  }
}

export function useSignOut() {
  const queryClient = useQueryClient()
  const leave = useLeaveAccount()

  return useMutation({
    mutationFn: async () => {
      // Nothing of the old user may start (or finish) once the session is gone.
      await queryClient.cancelQueries()
      return unwrapAuth(authClient.signOut())
    },
    onSuccess: () => leave(),
  })
}

/**
 * E-mails a 6-digit code for a destructive action. Resolves with
 * `{ cooldownSeconds }`; asking again within the cooldown fails with
 * `COOLDOWN` (`ApiError.retryAfter` has the seconds left).
 */
export function useConfirmationCode() {
  return useMutation({
    mutationFn: (input: { action: ConfirmationAction }) =>
      unwrap(api.api.account["confirmation-code"].$post({ json: input })),
  })
}

/**
 * Refreshes the session so the new name or e-mail shows up everywhere,
 * members lists included (they show my name and e-mail too).
 */
function useRefreshUser() {
  const router = useRouter()
  const queryClient = useQueryClient()

  return async () => {
    invalidateSession()
    await Promise.all([
      router.invalidate(),
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaceScope }),
    ])
  }
}

export function useUpdateName() {
  const refresh = useRefreshUser()

  return useMutation({
    mutationFn: (input: { name: string }) =>
      unwrapAuth(authClient.updateUser({ name: input.name })),
    onSuccess: () => refresh(),
  })
}

/** Step 1 of an e-mail change: sends a code to the CURRENT address. */
export function useSendCurrentEmailCode() {
  return useMutation({
    mutationFn: (input: { email: string }) =>
      unwrapAuth(
        authClient.emailOtp.sendVerificationOtp({
          email: input.email,
          type: "email-verification",
        })
      ),
  })
}

/**
 * Step 2: checks the code from the current address (`otp`, spent on success)
 * and sends a code to the NEW one. A wrong or expired `otp` fails with
 * `INVALID_OTP`.
 */
export function useRequestEmailChange() {
  return useMutation({
    mutationFn: (input: { newEmail: string; otp: string }) =>
      unwrapAuth(authClient.emailOtp.requestEmailChange(input)),
  })
}

/** Step 3: the code from the new address completes the change. */
export function useChangeEmail() {
  const refresh = useRefreshUser()

  return useMutation({
    mutationFn: (input: { newEmail: string; code: string }) =>
      unwrapAuth(
        authClient.emailOtp.changeEmail({
          newEmail: input.newEmail,
          otp: input.code,
        })
      ),
    onSuccess: () => refresh(),
  })
}

/** Wrong current password fails with `INVALID_PASSWORD`. */
export function useChangePassword() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: {
      currentPassword: string
      newPassword: string
      revokeOtherSessions: boolean
    }) => unwrapAuth(authClient.changePassword(input)),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.sessions }),
  })
}

/** `token` comes from the `useSessions` rows. */
export function useRevokeSession() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { token: string }) =>
      unwrapAuth(authClient.revokeSession(input)),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.sessions }),
  })
}

export function useRevokeOtherSessions() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => unwrapAuth(authClient.revokeOtherSessions()),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.sessions }),
  })
}

/**
 * Deletes the account after the e-mailed code or a passkey. `plan` must cover every owned
 * workspace. On success the session is gone: the cache is dropped and the user
 * is sent to sign-in.
 */
export function useDeleteAccount() {
  const leave = useLeaveAccount()

  return useMutation({
    mutationFn: (input: { plan: AccountDeletionStep[] } & ConfirmationProof) =>
      unwrap(api.api.account.$delete({ json: input })),
    onSuccess: () => leave(),
  })
}

/**
 * Refreshes the session user (the avatar everywhere) and the lists that show
 * my photo: workspaces I own and the members of every workspace.
 */
function useRefreshPhoto() {
  const queryClient = useQueryClient()
  const refreshUser = useRefreshUser()

  return () =>
    Promise.all([
      refreshUser(),
      queryClient.invalidateQueries({ queryKey: queryKeys.myWorkspaces }),
      queryClient.invalidateQueries({ queryKey: queryKeys.ownedWorkspaces }),
    ])
}

/** The profile photo's calls; each resolves once the app shows the change. */
export function usePhotoOps(): ImageOps {
  const refresh = useRefreshPhoto()

  async function settled(change: Promise<ImageChange>) {
    const result = await change
    await refresh()
    return result
  }

  return {
    upload: (blob, options) => settled(uploadPhoto(blob, options)),
    remove: () => settled(removePhoto()),
    restore: (target) => settled(restorePhoto(target)),
  }
}
