import { Hono } from "hono"

import { ApiError } from "../http/errors"
import { requireSession } from "../http/session"
import type { SessionEnv } from "../http/session"
import { jsonBody } from "../http/validate"
import { isAppConfigured, loadApp } from "./app-store"
import { disconnect, readConnection } from "./connection"
import { signState } from "./crypto"
import { githubWebUrl } from "./http"
import { githubCallbackUrls } from "./manifest"
import { startBody, webOrigin } from "./routes-support"
import type { GithubAccountState } from "./shared"

/** The signed-in person's own GitHub connection (mounted under /api/account/github). */
export const githubAccountRoutes = new Hono<SessionEnv>()
  .use(requireSession)

  .get("/", async (c) => {
    const [appConfigured, connection] = await Promise.all([
      isAppConfigured(),
      readConnection(c.var.user.id),
    ])
    const state: GithubAccountState = { appConfigured, connection }
    return c.json(state)
  })

  // The web sends the browser to `url`; GitHub returns it to /api/github/oauth/callback.
  .post("/connect", jsonBody(startBody), async (c) => {
    const app = await loadApp()
    if (!app) {
      throw new ApiError(
        409,
        "APP_NOT_CONFIGURED",
        "The GitHub App is not set up"
      )
    }
    const state = await signState({
      purpose: "oauth",
      userId: c.var.user.id,
      returnTo: c.req.valid("json").returnTo,
    })
    const url = new URL(`${githubWebUrl()}/login/oauth/authorize`)
    url.searchParams.set("client_id", app.clientId)
    url.searchParams.set("redirect_uri", githubCallbackUrls(webOrigin()).oauth)
    url.searchParams.set("state", state)
    url.searchParams.set("allow_signup", "false")
    return c.json({ url: url.toString() })
  })

  .delete("/", async (c) => {
    return c.json({ disconnected: await disconnect(c.var.user.id) })
  })
