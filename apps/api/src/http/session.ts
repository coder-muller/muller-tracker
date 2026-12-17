import { createMiddleware } from "hono/factory"

import { auth } from "../auth/server"
import { ApiError } from "./errors"

type SessionData = typeof auth.$Infer.Session

export type SessionEnv = {
  Variables: {
    user: SessionData["user"]
    session: SessionData["session"]
  }
}

/** Every custom route but the public invitation preview needs a session. */
export const requireSession = createMiddleware<SessionEnv>(async (c, next) => {
  const result = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!result) throw new ApiError(401, "UNAUTHORIZED", "Unauthorized")

  c.set("user", result.user)
  c.set("session", result.session)
  await next()
})
