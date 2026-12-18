import { Hono, type Context } from "hono"
import { eq, sql } from "drizzle-orm"

import { ADMIN_ROLE } from "../admin/shared"
import { getDb } from "../db"
import { githubInstallations } from "../db/schema"
import { ApiError } from "../http/errors"
import { requireSession, type SessionEnv } from "../http/session"
import { loadWorkspaceContext, requirePermission } from "../workspaces/context"
import { saveApp } from "./app-store"
import {
  exchangeCode,
  fetchGithubUser,
  saveConnection,
  userToken,
  visibleInstallations,
} from "./connection"
import { verifyState, type StatePurpose } from "./crypto"
import { field, githubCall, GithubUnavailableError, num, str } from "./http"
import { githubCallbackUrls } from "./manifest"
import { backTo, webOrigin } from "./routes-support"

type Ctx = Context<SessionEnv>

/** Where the flow started: a path of this app, or the page that owns the flow. */
function landing(returnPath: string | undefined, fallback: string) {
  return returnPath ?? fallback
}

/** A failure of a flow is a redirect with a reason, never a JSON page in the browser. */
async function guarded(
  c: Ctx,
  fallback: string,
  run: () => Promise<string>
): Promise<Response> {
  try {
    return c.redirect(await run())
  } catch (error) {
    if (error instanceof ApiError) {
      return c.redirect(backTo(fallback, "error", error.code.toLowerCase()))
    }
    if (error instanceof GithubUnavailableError) {
      return c.redirect(backTo(fallback, "error", "github_unavailable"))
    }
    throw error
  }
}

async function checkedState(c: Ctx, purpose: StatePurpose) {
  const checked = await verifyState(c.req.query("state"), {
    purpose,
    userId: c.var.user.id,
  })
  if (!checked.ok) {
    throw new ApiError(
      400,
      checked.reason === "expired" ? "STATE_EXPIRED" : "STATE_INVALID",
      "The link is invalid or expired: start again"
    )
  }
  return checked.payload
}

/**
 * Where GitHub sends the browser back (mounted under /api/github). They are
 * navigations, so they ride the session cookie; each checks the signed state
 * made for this very person and flow, then redirects to the web app.
 */
export const githubCallbackRoutes = new Hono<SessionEnv>()
  .use(requireSession)

  // The manifest flow ends here: swap the one-time code for the app's keys.
  .get("/manifest/callback", (c) =>
    guarded(c, "/admin", async () => {
      if (c.var.user.role !== ADMIN_ROLE) {
        throw new ApiError(404, "NOT_FOUND", "Not found")
      }
      await checkedState(c, "manifest")
      const code = c.req.query("code")
      if (!code) throw new ApiError(400, "INVALID_INPUT", "code is required")
      const response = await githubCall(
        `/app-manifests/${encodeURIComponent(code)}/conversions`,
        { method: "POST" }
      )
      const appId = num(response.json, "id")
      const slug = str(response.json, "slug")
      const clientId = str(response.json, "client_id")
      const clientSecret = str(response.json, "client_secret")
      const privateKey = str(response.json, "pem")
      if (
        !response.ok ||
        appId === undefined ||
        !slug ||
        !clientId ||
        !clientSecret ||
        !privateKey
      ) {
        throw new ApiError(
          409,
          "MANIFEST_FAILED",
          "GitHub did not return the app: start again"
        )
      }
      const saved = await saveApp(
        {
          appId,
          slug,
          ownerLogin: str(field(response.json, "owner"), "login") ?? "",
          htmlUrl: str(response.json, "html_url") ?? "",
          clientId,
          clientSecret,
          privateKey,
          webhookSecret: str(response.json, "webhook_secret") ?? null,
        },
        c.var.user.id
      )
      if (!saved) {
        throw new ApiError(
          409,
          "APP_ALREADY_CONFIGURED",
          "The GitHub App is already created"
        )
      }
      return backTo("/admin", "configured")
    })
  )

  // The person authorised the app: keep their tokens (they expire, so the refresh token too).
  .get("/oauth/callback", (c) =>
    guarded(c, "/account", async () => {
      const state = await checkedState(c, "oauth")
      const code = c.req.query("code")
      if (!code) {
        throw new ApiError(
          409,
          "OAUTH_DENIED",
          "GitHub did not authorize the app"
        )
      }
      const grant = await exchangeCode(
        code,
        githubCallbackUrls(webOrigin()).oauth
      )
      if (!grant) {
        throw new ApiError(
          409,
          "OAUTH_FAILED",
          "GitHub did not accept the code"
        )
      }
      const github = await fetchGithubUser(grant.accessToken)
      if (!github) {
        throw new ApiError(
          409,
          "OAUTH_FAILED",
          "GitHub did not return the account"
        )
      }
      await saveConnection(c.var.user.id, github, grant)
      return backTo(landing(state.r, "/account"), "connected")
    })
  )

  // The app was installed (or changed): link it to the workspace the person started from.
  .get("/install/callback", async (c) => {
    // Repositories changed on GitHub's side: no flow of ours is involved.
    if (!c.req.query("state")) {
      return c.redirect(backTo("/settings/workspace", "updated"))
    }
    return await guarded(c, "/settings/workspace", async () => {
      const state = await checkedState(c, "install")
      const organizationId = state.o
      const installationId = Number(c.req.query("installation_id"))
      if (!organizationId || !Number.isSafeInteger(installationId)) {
        throw new ApiError(400, "INVALID_INPUT", "installation_id is required")
      }
      // Still allowed to manage this workspace, now (the state is minutes old).
      requirePermission(
        await loadWorkspaceContext(c.var.user.id, organizationId),
        { organization: ["update"] }
      )
      // Only an installation the person's own GitHub account can see: a link
      // someone else made, or an id typed by hand, links nothing.
      const mine = await visibleInstallations(await userToken(c.var.user.id))
      const found = mine.find((item) => item.id === installationId)
      if (!found) {
        throw new ApiError(
          409,
          "INSTALLATION_NOT_VISIBLE",
          "Your GitHub account cannot see that installation"
        )
      }
      // One installation serves one workspace: another one holding it would read its repositories.
      const [holder] = await getDb()
        .select({ organizationId: githubInstallations.organizationId })
        .from(githubInstallations)
        .where(eq(githubInstallations.installationId, found.id))
        .limit(1)
      if (holder && holder.organizationId !== organizationId) {
        throw new ApiError(
          409,
          "INSTALLATION_ALREADY_LINKED",
          "That installation is already linked to another workspace"
        )
      }
      await getDb()
        .insert(githubInstallations)
        .values({
          organizationId,
          installationId: found.id,
          accountLogin: found.accountLogin,
          accountType: found.accountType,
          repositorySelection: found.repositorySelection,
          installedByUserId: c.var.user.id,
        })
        .onConflictDoUpdate({
          target: githubInstallations.organizationId,
          // The merge method the workspace chose stays.
          set: {
            installationId: found.id,
            accountLogin: found.accountLogin,
            accountType: found.accountType,
            repositorySelection: found.repositorySelection,
            installedByUserId: c.var.user.id,
            updatedAt: sql`now()`,
          },
        })
      return backTo(landing(state.r, "/settings/workspace"), "installed")
    })
  })
