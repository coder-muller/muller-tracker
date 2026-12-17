import { createFileRoute, redirect } from "@tanstack/react-router"

import { getActiveWorkspaceId } from "@/lib/auth/session"
import { queryClient } from "@/lib/query-client"
import { queryKeys } from "@/lib/query-keys"
import { getLastProjectKey } from "@/lib/tasks/local"
import type { Project } from "@/lib/tasks/shared"

/**
 * The signed-in home: sign-in, onboarding and invitations all land here, and
 * it sends them to the project they were last in (or to every project).
 */
export const Route = createFileRoute("/_authed/_shell/inbox")({
  beforeLoad: ({ context }) => {
    const workspaceId = getActiveWorkspaceId(context.session)
    const key = getLastProjectKey(workspaceId)
    // A project archived since is not worth landing on.
    const known = queryClient.getQueryData<Project[]>(
      queryKeys.projects(workspaceId)
    )
    if (key && (!known || known.some((project) => project.key === key))) {
      throw redirect({ to: "/projects/$key", params: { key }, replace: true })
    }
    throw redirect({ to: "/projects", replace: true })
  },
})
