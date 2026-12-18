import { Hono } from "hono"
import { z } from "zod"

import { requireAdmin } from "../admin/require-admin"
import { ApiError } from "../http/errors"
import { requireSession, type SessionEnv } from "../http/session"
import { jsonBody } from "../http/validate"
import { isAppConfigured, readAppConfig } from "./app-store"
import { signState } from "./crypto"
import { githubWebUrl } from "./http"
import { buildManifest, isOrgLogin, manifestAction } from "./manifest"
import { webOrigin } from "./routes-support"
import type { GithubAdminState, GithubManifestStart } from "./shared"
import { getEnv } from "../env"

const manifestBody = z.strictObject({
  /** An organization to own the app; the admin's own account without it. */
  org: z
    .string()
    .trim()
    .max(39)
    .refine(
      (value) => value === "" || isOrgLogin(value),
      "Not a GitHub organization name"
    )
    .optional(),
})

/** The platform's GitHub App: platform admins only (mounted under /api/admin/github). */
export const githubAdminRoutes = new Hono<SessionEnv>()
  .use(requireSession)
  .use(requireAdmin)

  .get("/", async (c) => {
    const state: GithubAdminState = { app: await readAppConfig() }
    return c.json(state)
  })

  // The web POSTs `manifest` as a form field to `action` (GitHub's manifest flow).
  .post("/manifest", jsonBody(manifestBody), async (c) => {
    if (await isAppConfigured()) {
      throw new ApiError(
        409,
        "APP_ALREADY_CONFIGURED",
        "The GitHub App is already created"
      )
    }
    const org = c.req.valid("json").org || undefined
    const state = await signState({
      purpose: "manifest",
      userId: c.var.user.id,
    })
    const start: GithubManifestStart = {
      action: manifestAction(githubWebUrl(), state, org),
      manifest: buildManifest({
        baseUrl: webOrigin(),
        production: getEnv().NODE_ENV === "production",
      }),
      state,
    }
    return c.json(start)
  })
