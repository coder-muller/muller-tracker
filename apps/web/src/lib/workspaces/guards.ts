import { redirect } from "@tanstack/react-router"

import { api, isApiError, unwrap } from "@/lib/api"
import { queryClient } from "@/lib/query-client"
import { queryKeys } from "@/lib/query-keys"
import { can } from "@/lib/workspaces/queries"
import type { CurrentWorkspace } from "@/lib/workspaces/types"

/**
 * For route guards: without `audit:read` the screen would only
 * answer 403, so the member goes back to the app.
 * Shares the query cache with the screens, so the answer is not fetched twice.
 * Loaded on demand (`import()`), because the guards live in the entry chunk and
 * the query layer must not.
 */
export async function requireAuditAccess(workspaceId: string | null) {
  await requireAccess(workspaceId, (me) => can(me, "audit", "read"))
}

async function requireAccess(
  workspaceId: string | null,
  allowed: (me: CurrentWorkspace["me"]) => boolean
) {
  let current: CurrentWorkspace
  try {
    current = await queryClient.ensureQueryData({
      queryKey: queryKeys.current(workspaceId),
      queryFn: (): Promise<CurrentWorkspace> =>
        unwrap(api.api.workspaces.current.$get()),
    })
  } catch (error) {
    // A 4xx (the workspace is gone from under me) is the shell's recovery to
    // handle; only a failed request is an error here.
    if (isApiError(error) && error.status >= 400 && error.status < 500) return
    throw error
  }

  if (!allowed(current.me)) {
    throw redirect({ to: "/inbox", replace: true })
  }
}
