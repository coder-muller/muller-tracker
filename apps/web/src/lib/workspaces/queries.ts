import type {
  PermissionAction,
  PermissionResource,
} from "api/workspaces-shared"
import { useQuery } from "@tanstack/react-query"

import { api, unwrap } from "@/lib/api"
import type { authClient } from "@/lib/auth/client"
import { queryKeys } from "@/lib/query-keys"
import { isPendingInvitation } from "@/lib/workspaces/pending-invitations"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"
import type {
  CurrentWorkspace,
  InvitationPreview,
  MyInvitation,
  WorkspaceMembers,
} from "@/lib/workspaces/types"

/** The active workspace and what I may do in it. Disabled until there is one. */
export function useCurrentWorkspace() {
  const workspaceId = useActiveWorkspaceId()

  return useQuery({
    queryKey: queryKeys.current(workspaceId),
    queryFn: (): Promise<CurrentWorkspace> =>
      unwrap(api.api.workspaces.current.$get()),
    enabled: workspaceId !== null,
  })
}

/** Members (with their access) and pending invitations of the active workspace. */
export function useWorkspaceMembers() {
  const workspaceId = useActiveWorkspaceId()

  return useQuery({
    queryKey: queryKeys.members(workspaceId),
    queryFn: (): Promise<WorkspaceMembers> =>
      unwrap(api.api.workspaces.members.$get()),
    enabled: workspaceId !== null,
  })
}

/** What better-auth answers for each workspace I belong to (types only). */
type MyWorkspace = NonNullable<
  Awaited<ReturnType<typeof authClient.organization.list>>["data"]
>[number]

/**
 * Every workspace I belong to, for the switcher. The same endpoint as
 * `authClient.organization.list()`, called with plain `fetch`: the header
 * mounts this on every page, and the auth client is a chunk of its own that
 * the shell must not have to load.
 */
export function useMyWorkspaces() {
  return useQuery({
    queryKey: queryKeys.myWorkspaces,
    queryFn: (): Promise<MyWorkspace[]> =>
      unwrap(
        fetch("/api/auth/organization/list", {
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        })
      ),
  })
}

/** Invitations to me that can still be answered (pending, not expired). */
export function useMyInvitations() {
  return useQuery({
    queryKey: queryKeys.myInvitations,
    queryFn: async (): Promise<MyInvitation[]> => {
      const { invitations } = await unwrap(api.api.account.invitations.$get())
      return invitations
    },
    select: (invitations) => {
      const now = Date.now()
      return invitations.filter((invitation) =>
        isPendingInvitation(invitation, now)
      )
    },
  })
}

/** What the public invite page shows. Works signed in or out. */
export function useInvitationPreview(invitationId: string) {
  return useQuery({
    queryKey: queryKeys.invitation(invitationId),
    queryFn: (): Promise<InvitationPreview> =>
      unwrap(api.api.invitations[":id"].$get({ param: { id: invitationId } })),
    // Someone may open the link twice; the status must be current.
    staleTime: 0,
  })
}

/** Whether `me` may do `action` on `resource` (the owner may do anything). */
export function can<R extends PermissionResource>(
  me: CurrentWorkspace["me"] | undefined,
  resource: R,
  action: PermissionAction<R>
): boolean {
  if (!me) return false
  if (me.isOwner) return true
  return me.permissions[resource]?.includes(action) ?? false
}

/** `can` for the active workspace; false while it loads. */
export function useCan<R extends PermissionResource>(
  resource: R,
  action: PermissionAction<R>
): boolean {
  const { data } = useCurrentWorkspace()
  return can(data?.me, resource, action)
}
