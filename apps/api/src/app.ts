import { Hono, type Context } from "hono"
import { bodyLimit } from "hono/body-limit"
import { createMiddleware } from "hono/factory"

import { accountRoutes } from "./account/routes"
import { adminRoutes } from "./admin/routes"
import { maskOtpStatus } from "./auth/mask-otp-status"
import { auth } from "./auth/server"
import { githubAccountRoutes } from "./github/account-routes"
import { githubAdminRoutes } from "./github/admin-routes"
import { githubCallbackRoutes } from "./github/callback-routes"
import { handleError } from "./http/errors"
import { writeRateLimit } from "./http/write-rate-limit"
import { imageRoutes } from "./images/routes"
import { mcpRoutes } from "./mcp/routes"
import { realtimeRoutes } from "./realtime/routes"
import { publicInvitationRoutes } from "./workspaces/public-invitation-routes"
import { workspacesRoutes } from "./workspaces/routes"
import { retryOnSlugConflict } from "./workspaces/slug"

/**
 * Every body here is a few fields of JSON. 160 KB leaves room for a 20k
 * character description in CJK or escaped as \uXXXX (up to ~120 KB), so it
 * gets a validation error instead of a 413.
 */
const MAX_BODY_BYTES = 160 * 1024
const CREATE_WORKSPACE_PATH = "/api/auth/organization/create"

const payloadTooLarge = (c: Context) =>
  c.json(
    { code: "PAYLOAD_TOO_LARGE", message: "Request body is too large" },
    413
  )
const defaultBodyLimit = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: payloadTooLarge,
})

/** Personal data (profile, member emails and access): browsers and proxies must not keep a copy. */
const noStore = createMiddleware(async (c, next) => {
  await next()
  // After the handler, on the final response: a handler that returns a raw
  // `new Response` would otherwise drop a header set beforehand. Only the
  // headers change, so a streaming body is never recreated or buffered.
  c.res.headers.set("Cache-Control", "no-store")
})

const writeLimit = writeRateLimit()

/**
 * One chained expression so `AppType` carries every route's request and
 * response types for `hc<AppType>` in the web app.
 */
export const app = new Hono()
  .basePath("/api")
  .onError(handleError)
  .use(defaultBodyLimit)
  .get("/health", (c) => c.json({ status: "ok" }))
  // better-auth owns everything under its basePath (/api/auth).
  .on(["GET", "POST"], "/auth/*", async (c) => {
    const handle = async () => {
      if (c.req.method !== "POST" || c.req.path !== CREATE_WORKSPACE_PATH) {
        return auth.handler(c.req.raw)
      }
      // Two creations of one name can race for the same slug: run again.
      const body = await c.req.text()
      return retryOnSlugConflict({
        attempt: () => {
          const request = new Request(c.req.url, {
            method: "POST",
            headers: c.req.raw.headers,
            body,
          })
          return { request, run: () => auth.handler(request) }
        },
      })
    }
    return maskOtpStatus(c.req.path, await handle())
  })
  .use("/me", noStore)
  .use("/account/*", noStore)
  .use("/workspaces/*", noStore)
  .use("/admin/*", noStore)
  .use("/realtime/*", noStore)
  .use("/github/*", noStore)
  .use("/mcp", noStore)
  .get("/me", async (c) => {
    const result = await auth.api.getSession({ headers: c.req.raw.headers })
    if (!result) return c.json({ message: "Unauthorized" }, 401)
    // Never the session token: the cookie carries it, scripts don't need it.
    const { id, expiresAt, createdAt } = result.session
    return c.json(
      { user: result.user, session: { id, expiresAt, createdAt } },
      200
    )
  })
  // Per-user cap on writes; better-auth's limiter only covers /api/auth/*.
  .use("/workspaces/*", writeLimit)
  .use("/account/*", writeLimit)
  .route("/workspaces", workspacesRoutes)
  .route("/account", accountRoutes)
  .route("/admin", adminRoutes)
  .route("/admin/github", githubAdminRoutes)
  // GitHub's redirects land here as browser navigations (see github/callback-routes.ts).
  .route("/github", githubCallbackRoutes)
  .route("/account/github", githubAccountRoutes)
  .route("/realtime", realtimeRoutes)
  .route("/images", imageRoutes)
  // Agents: a bearer key, no session or cookie (see mcp/routes.ts).
  .route("/mcp", mcpRoutes)
  .route("/invitations", publicInvitationRoutes)

export type AppType = typeof app
