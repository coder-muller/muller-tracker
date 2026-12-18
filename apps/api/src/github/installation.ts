import { eq } from "drizzle-orm"

import { getDb } from "../db"
import { githubInstallations } from "../db/schema"
import { loadApp } from "./app-store"
import { githubCall, GithubUnavailableError, str } from "./http"
import { createAppJwt } from "./jwt"
import type { MergeMethod } from "./shared"

export type WorkspaceInstallation = {
  installationId: number
  accountLogin: string
  accountType: "User" | "Organization"
  repositorySelection: "all" | "selected"
  mergeMethod: MergeMethod
}

export async function readInstallation(
  organizationId: string
): Promise<WorkspaceInstallation | null> {
  const [row] = await getDb()
    .select({
      installationId: githubInstallations.installationId,
      accountLogin: githubInstallations.accountLogin,
      accountType: githubInstallations.accountType,
      repositorySelection: githubInstallations.repositorySelection,
      mergeMethod: githubInstallations.mergeMethod,
    })
    .from(githubInstallations)
    .where(eq(githubInstallations.organizationId, organizationId))
    .limit(1)
  return row ?? null
}

type CachedToken = { token: string; expiresAt: number }

const tokens = new Map<number, CachedToken>()
/** An installation token is renewed this long before GitHub ends it. */
const EARLY_MS = 2 * 60_000

/** For tests: forget cached installation tokens. */
export function clearInstallationTokens() {
  tokens.clear()
}

export type InstallationToken =
  | { ok: true; token: string }
  | { ok: false; reason: "app_not_configured" | "not_installed" }

/**
 * An installation access token, from the app's JWT; kept until shortly
 * before it ends. GitHub answering 404 (the installation is gone) or 401
 * reads as not installed; anything else is "unavailable".
 */
export async function installationToken(
  installationId: number
): Promise<InstallationToken> {
  const cached = tokens.get(installationId)
  if (cached && cached.expiresAt - EARLY_MS > Date.now()) {
    return { ok: true, token: cached.token }
  }
  const app = await loadApp()
  if (!app) return { ok: false, reason: "app_not_configured" }
  const response = await githubCall(
    `/app/installations/${installationId}/access_tokens`,
    {
      method: "POST",
      token: createAppJwt({ issuer: app.clientId, privateKey: app.privateKey }),
    }
  )
  if (response.rateLimited) throw new GithubUnavailableError()
  if (response.status === 404 || response.status === 403) {
    tokens.delete(installationId)
    return { ok: false, reason: "not_installed" }
  }
  const token = str(response.json, "token")
  const expires = str(response.json, "expires_at")
  if (!response.ok || !token) throw new GithubUnavailableError()
  tokens.set(installationId, {
    token,
    expiresAt: expires ? Date.parse(expires) : Date.now() + 50 * 60_000,
  })
  return { ok: true, token }
}
