import { useCallback, useEffect, useRef } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"

import { invalidateSession } from "@/lib/auth/session"
import { queryKeys } from "@/lib/query-keys"
import { setWorkspaceChangedHandler } from "@/lib/workspaces/workspace-header"

/**
 * Call after anything that changes which workspace is active or which workspaces I
 * belong to (create, switch, accept, leave, delete, transfer). It forgets the
 * cached session, re-runs the route guards (a user left with no workspace lands
 * on onboarding, one who just got a workspace leaves it) and refreshes every
 * query that depends on the workspace. Resolves when the guards have run.
 */
export function useRefreshWorkspaces() {
  const queryClient = useQueryClient()
  const router = useRouter()

  return useCallback(async () => {
    invalidateSession()
    await router.invalidate()
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaceScope }),
      queryClient.invalidateQueries({ queryKey: queryKeys.myWorkspaces }),
      queryClient.invalidateQueries({ queryKey: queryKeys.myInvitations }),
      queryClient.invalidateQueries({ queryKey: queryKeys.ownedWorkspaces }),
    ])
  }, [queryClient, router])
}

/**
 * Mount once in the signed-in layout: a 409 `WORKSPACE_CHANGED` from any
 * `/api/workspaces/*` call (another tab switched workspaces) refreshes the workspaces,
 * re-running the guards, instead of showing an error.
 */
export function useWorkspaceChangedRefresh() {
  const refresh = useRefreshWorkspaces()
  const running = useRef(false)

  useEffect(() => {
    setWorkspaceChangedHandler(() => {
      if (running.current) return
      running.current = true
      void refresh().finally(() => {
        running.current = false
      })
    })
    return () => setWorkspaceChangedHandler(null)
  }, [refresh])
}
