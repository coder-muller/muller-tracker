import { useEffect, useRef } from "react"

import { apiErrorMessage, isApiError, unwrapAuth } from "@/lib/api"
import { authClient } from "@/lib/auth/lazy-client"
import { useCurrentWorkspace } from "@/lib/workspaces/queries"
import { useRefreshWorkspaces } from "@/lib/workspaces/refresh"
import { toast } from "@/lib/toast"

/** The session points at a workspace I no longer belong to (removed, or deleted). */
const STALE_WORKSPACE_CODES = new Set([
  "NO_ACTIVE_WORKSPACE",
  "FORBIDDEN",
  "NOT_FOUND",
])

/**
 * If the active workspace is gone from under me (the owner removed me or deleted
 * it while I was away), clear it from the session and re-run the guards: they
 * activate another workspace I belong to, or send me to onboarding.
 */
export function useWorkspaceRecovery() {
  const { error } = useCurrentWorkspace()
  const refresh = useRefreshWorkspaces()
  const running = useRef(false)

  const stale = isApiError(error) && STALE_WORKSPACE_CODES.has(error.code)

  useEffect(() => {
    if (!stale || running.current) return
    running.current = true

    void (async () => {
      try {
        await unwrapAuth(
          authClient.organization.setActive({ organizationId: null })
        )
        await refresh()
      } catch (failure) {
        toast.error(
          apiErrorMessage(
            failure,
            "Não foi possível voltar para seus workspaces. Atualize a página."
          )
        )
      } finally {
        running.current = false
      }
    })()
  }, [stale, refresh])
}
