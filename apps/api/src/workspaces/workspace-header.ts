import { createMiddleware } from "hono/factory"

import { ApiError } from "../http/errors"
import type { SessionEnv } from "../http/session"

export const WORKSPACE_ID_HEADER = "x-workspace-id"

/**
 * The web sends the workspace its UI believes is active with every /api/workspaces
 * request. When the session moved on (another tab switched workspaces, the person
 * was removed), answering would show or change another workspace's data, so the
 * request is refused and the web refreshes instead.
 */
export function assertWorkspaceUnchanged(
  claimed: string | null | undefined,
  active: string | null | undefined
) {
  const wanted = claimed?.trim()
  if (!wanted) return
  if (wanted === (active ?? null)) return

  throw new ApiError(
    409,
    "WORKSPACE_CHANGED",
    "The active workspace changed; refresh and try again"
  )
}

/** Needs `requireSession` first, and runs before the workspace is resolved. */
export const requireSameWorkspace = createMiddleware<SessionEnv>(
  async (c, next) => {
    assertWorkspaceUnchanged(
      c.req.header(WORKSPACE_ID_HEADER),
      c.var.session.activeOrganizationId
    )
    await next()
  }
)
