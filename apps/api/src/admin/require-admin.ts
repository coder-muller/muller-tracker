import { createMiddleware } from "hono/factory"

import { ApiError } from "../http/errors"
import type { SessionEnv } from "../http/session"
import { ADMIN_ROLE } from "./shared"

/**
 * Admins only. A signed-in non-admin gets 404, never 403, so probing
 * /api/admin tells nothing; without a session it is the usual 401 of every
 * custom route. Needs `requireSession` first.
 */
export const requireAdmin = createMiddleware<SessionEnv>(async (c, next) => {
  if (c.var.user.role !== ADMIN_ROLE) {
    throw new ApiError(404, "NOT_FOUND", "Not found")
  }
  await next()
})
