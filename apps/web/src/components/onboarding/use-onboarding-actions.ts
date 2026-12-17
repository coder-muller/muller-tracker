import { useRef } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"

import { unwrapAuth } from "@/lib/api"
import { authClient } from "@/lib/auth/client"
import { invalidateSession } from "@/lib/auth/session"
import { queryKeys } from "@/lib/query-keys"
import type { Mark } from "@/components/workspaces/workspace-mark"
import { uploadFirstLogo } from "@/lib/workspaces/logo-api"
import { makeSlug } from "@/lib/workspaces/workspace-mutations"

/**
 * What onboarding changes behind the scenes, WITHOUT `useRefreshWorkspaces`:
 * that hook re-runs the route guards, and a guard that finds a workspace on
 * /onboarding sends the person to /inbox, cutting the flow short. Here the
 * session is forgotten and the next navigation (which carries `?step=invite`
 * or goes to /inbox) is what runs the guards.
 */
function useRefreshQueries() {
  const queryClient = useQueryClient()

  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaceScope }),
      queryClient.invalidateQueries({ queryKey: queryKeys.myWorkspaces }),
      queryClient.invalidateQueries({ queryKey: queryKeys.myInvitations }),
    ])
}

/**
 * Creates the first workspace, makes it active and moves to the invite step.
 * Retry-safe: once the workspace exists its id is remembered, so a retry after a
 * failed activation only activates it and never creates a second workspace.
 */
export function useCreateFirstWorkspace() {
  const navigate = useNavigate()
  const refresh = useRefreshQueries()
  const createdId = useRef<string | null>(null)
  const logoTried = useRef(false)

  const create = useMutation({
    mutationFn: async (input: {
      name: string
      mark: Mark
      logoBlob?: Blob | null
    }) => {
      let workspaceId = createdId.current

      if (workspaceId === null) {
        const workspace = await unwrapAuth(
          authClient.organization.create({
            name: input.name,
            slug: makeSlug(input.name),
            markShape: input.mark.shape,
            markPalette: input.mark.palette,
          })
        )
        workspaceId = workspace.id
        createdId.current = workspaceId
      }

      await unwrapAuth(
        authClient.organization.setActive({ organizationId: workspaceId })
      )

      // The picture the person chose goes up now that the workspace is active; if
      // it fails the workspace keeps its mark and the caller says so.
      let logoSent = true
      if (input.logoBlob && !logoTried.current) {
        logoTried.current = true
        logoSent = await uploadFirstLogo(input.logoBlob, workspaceId)
      }
      return { id: workspaceId, logoSent }
    },
    onSuccess: async () => {
      invalidateSession()
      await navigate({ to: "/onboarding", search: { step: "invite" } })
      await refresh()
    },
  })

  /** Once the workspace exists, the next try only activates it. Read in handlers. */
  return { create, wasCreated: () => createdId.current !== null }
}

/**
 * Accepts an invitation and activates its workspace. Navigation is the caller's.
 * Retry-safe: an accepted invitation is remembered, so a retry after a failed
 * activation only activates (accepting twice would fail).
 */
export function useJoinWorkspace() {
  const queryClient = useQueryClient()
  const accepted = useRef(new Map<string, string>())

  return useMutation({
    mutationFn: async (input: { invitationId: string }) => {
      let workspaceId = accepted.current.get(input.invitationId)

      if (workspaceId === undefined) {
        const { invitation } = await unwrapAuth(
          authClient.organization.acceptInvitation({
            invitationId: input.invitationId,
          })
        )
        workspaceId = invitation.organizationId
        accepted.current.set(input.invitationId, workspaceId)
      }

      await unwrapAuth(
        authClient.organization.setActive({ organizationId: workspaceId })
      )
      invalidateSession()

      // Not awaited: the list must not refetch (and reshuffle the step) before
      // the caller has moved on to "joined".
      void queryClient.invalidateQueries({ queryKey: queryKeys.myInvitations })
      void queryClient.invalidateQueries({
        queryKey: queryKeys.invitation(input.invitationId),
      })
      return { workspaceId }
    },
  })
}

/** Leaves onboarding for the app, with fresh data. */
export function useFinishOnboarding() {
  const navigate = useNavigate()
  const refresh = useRefreshQueries()

  return async () => {
    invalidateSession()
    await navigate({ to: "/inbox", replace: true })
    await refresh()
  }
}
