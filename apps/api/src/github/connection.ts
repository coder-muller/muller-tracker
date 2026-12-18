import { eq } from "drizzle-orm"

import { getDb } from "../db"
import { githubConnections } from "../db/schema"
import { ApiError } from "../http/errors"
import { loadApp } from "./app-store"
import { decryptSecret, encryptSecret } from "./crypto"
import {
  field,
  githubCall,
  GithubUnavailableError,
  list,
  messageOf,
  num,
  str,
} from "./http"
import type { GithubConnection } from "./shared"

/** A token this close to its end is renewed first. */
const RENEW_MARGIN_MS = 60_000

export type TokenGrant = {
  accessToken: string
  expiresAt: Date | null
  refreshToken: string | null
  refreshExpiresAt: Date | null
}

/** What GitHub's token endpoint answers, as a grant; null when it refused. */
function parseGrant(json: unknown, now = Date.now()): TokenGrant | null {
  const accessToken = str(json, "access_token")
  if (!accessToken) return null
  const expiresIn = num(json, "expires_in")
  const refreshIn = num(json, "refresh_token_expires_in")
  return {
    accessToken,
    expiresAt:
      expiresIn === undefined ? null : new Date(now + expiresIn * 1000),
    refreshToken: str(json, "refresh_token") ?? null,
    refreshExpiresAt:
      refreshIn === undefined ? null : new Date(now + refreshIn * 1000),
  }
}

/** Trades the code of the OAuth redirect for the person's tokens. */
export async function exchangeCode(code: string, redirectUri: string) {
  const app = await loadApp()
  if (!app) return null
  const response = await githubCall("/login/oauth/access_token", {
    method: "POST",
    host: "web",
    body: {
      client_id: app.clientId,
      client_secret: app.clientSecret,
      code,
      redirect_uri: redirectUri,
    },
  })
  return parseGrant(response.json)
}

export async function fetchGithubUser(accessToken: string) {
  const response = await githubCall("/user", { token: accessToken })
  const id = num(response.json, "id")
  const login = str(response.json, "login")
  if (!response.ok || id === undefined || !login) return null
  return { id, login, avatarUrl: str(response.json, "avatar_url") ?? null }
}

/** Saves (or replaces) the person's connection. */
export async function saveConnection(
  userId: string,
  github: { id: number; login: string; avatarUrl: string | null },
  grant: TokenGrant
) {
  const values = {
    githubUserId: github.id,
    login: github.login,
    avatarUrl: github.avatarUrl,
    accessTokenEnc: await encryptSecret(grant.accessToken, "user-tokens"),
    accessExpiresAt: grant.expiresAt,
    refreshTokenEnc: grant.refreshToken
      ? await encryptSecret(grant.refreshToken, "user-tokens")
      : null,
    refreshExpiresAt: grant.refreshExpiresAt,
    updatedAt: new Date(),
  }
  await getDb()
    .insert(githubConnections)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: githubConnections.userId, set: values })
}

export async function readConnection(
  userId: string
): Promise<GithubConnection | null> {
  const [row] = await getDb()
    .select({
      githubUserId: githubConnections.githubUserId,
      login: githubConnections.login,
      avatarUrl: githubConnections.avatarUrl,
      createdAt: githubConnections.createdAt,
    })
    .from(githubConnections)
    .where(eq(githubConnections.userId, userId))
    .limit(1)
  if (!row) return null
  return {
    githubUserId: row.githubUserId,
    login: row.login,
    avatarUrl: row.avatarUrl,
    connectedAt: row.createdAt.toISOString(),
  }
}

async function readRow(userId: string) {
  const [row] = await getDb()
    .select()
    .from(githubConnections)
    .where(eq(githubConnections.userId, userId))
    .limit(1)
  return row ?? null
}

const refreshing = new Map<string, Promise<string>>()

function notConnected(): never {
  throw new ApiError(409, "NOT_CONNECTED", "Connect your GitHub account first")
}

function tokenExpired(): never {
  throw new ApiError(
    409,
    "TOKEN_EXPIRED",
    "Your GitHub connection expired: connect your GitHub account again"
  )
}

/**
 * GitHub did not hand out a token. Only a refusal of the grant itself (an
 * OAuth `error` such as bad_refresh_token, or a 400/401) means the person
 * must connect again; an outage or a throttle says nothing about the grant.
 */
function refusedRefresh(response: { status: number; json: unknown }): never {
  const error = str(response.json, "error")
  const refused =
    response.status === 400 ||
    response.status === 401 ||
    (response.status < 500 &&
      error !== undefined &&
      error !== "temporarily_unavailable")
  if (refused) return tokenExpired()
  throw new GithubUnavailableError()
}

async function refresh(userId: string): Promise<string> {
  const row = await readRow(userId)
  if (!row) return notConnected()
  // Another request (or process) may have renewed it while this one waited.
  if (
    row.accessExpiresAt === null ||
    row.accessExpiresAt.getTime() - Date.now() > RENEW_MARGIN_MS
  ) {
    return decryptSecret(row.accessTokenEnc, "user-tokens")
  }
  const app = await loadApp()
  if (!app) return tokenExpired()
  if (
    !row.refreshTokenEnc ||
    (row.refreshExpiresAt && row.refreshExpiresAt.getTime() <= Date.now())
  ) {
    return tokenExpired()
  }
  const currentRefreshToken = await decryptSecret(
    row.refreshTokenEnc,
    "user-tokens"
  )
  const response = await githubCall("/login/oauth/access_token", {
    method: "POST",
    host: "web",
    body: {
      client_id: app.clientId,
      client_secret: app.clientSecret,
      grant_type: "refresh_token",
      refresh_token: currentRefreshToken,
    },
  })
  const grant = parseGrant(response.json)
  if (!grant) return refusedRefresh(response)
  await saveConnection(
    userId,
    { id: row.githubUserId, login: row.login, avatarUrl: row.avatarUrl },
    {
      ...grant,
      // GitHub may not rotate it: the one we hold keeps working.
      refreshToken: grant.refreshToken ?? currentRefreshToken,
      refreshExpiresAt: grant.refreshToken
        ? grant.refreshExpiresAt
        : (grant.refreshExpiresAt ?? row.refreshExpiresAt),
    }
  )
  return grant.accessToken
}

/**
 * The person's GitHub token, renewed first when it is about to end (GitHub
 * App user tokens last hours). NOT_CONNECTED without a connection,
 * TOKEN_EXPIRED when GitHub no longer renews it.
 */
export async function userToken(userId: string): Promise<string> {
  const row = await readRow(userId)
  if (!row) return notConnected()
  if (
    row.accessExpiresAt === null ||
    row.accessExpiresAt.getTime() - Date.now() > RENEW_MARGIN_MS
  ) {
    return decryptSecret(row.accessTokenEnc, "user-tokens")
  }
  const pending = refreshing.get(userId)
  if (pending) return pending
  const run = refresh(userId).finally(() => refreshing.delete(userId))
  refreshing.set(userId, run)
  return run
}

/** Removes the connection; tells GitHub to revoke the grant, best effort. */
export async function disconnect(userId: string) {
  const row = await readRow(userId)
  if (!row) return false
  await getDb()
    .delete(githubConnections)
    .where(eq(githubConnections.userId, userId))
  try {
    const app = await loadApp()
    if (app) {
      await githubCall(`/applications/${app.clientId}/grant`, {
        method: "DELETE",
        basic: { user: app.clientId, password: app.clientSecret },
        body: {
          access_token: await decryptSecret(row.accessTokenEnc, "user-tokens"),
        },
      })
    }
  } catch (error) {
    // Revoking is a courtesy: the tokens are gone from here either way.
    if (!(error instanceof GithubUnavailableError))
      console.error("[github] revoke failed")
  }
  return true
}

/** The installations of this app the person can see (their own account's and their organizations'). */
export async function visibleInstallations(accessToken: string) {
  const found: {
    id: number
    accountLogin: string
    accountType: "User" | "Organization"
    repositorySelection: "all" | "selected"
  }[] = []
  for (let page = 1; page <= 10; page++) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- pages are read in order
    const response = await githubCall(
      `/user/installations?per_page=100&page=${page}`,
      { token: accessToken }
    )
    if (!response.ok)
      throw new ApiError(502, "GITHUB_UNAVAILABLE", messageOf(response))
    const items = list(response.json, "installations")
    for (const item of items) {
      const id = num(item, "id")
      const account = field(item, "account")
      const login = str(account, "login")
      if (id === undefined || !login) continue
      found.push({
        id,
        accountLogin: login,
        accountType:
          str(account, "type") === "Organization" ? "Organization" : "User",
        repositorySelection:
          str(item, "repository_selection") === "selected" ? "selected" : "all",
      })
    }
    if (items.length < 100) break
  }
  return found
}
