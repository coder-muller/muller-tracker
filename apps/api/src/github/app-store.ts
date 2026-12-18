import { eq } from "drizzle-orm"

import { getDb } from "../db"
import { githubApp } from "../db/schema"
import { decryptSecret, encryptSecret } from "./crypto"
import { githubWebUrl } from "./http"
import type { GithubAppConfig } from "./shared"

export type LoadedApp = {
  appId: number
  slug: string
  ownerLogin: string
  htmlUrl: string
  clientId: string
  clientSecret: string
  privateKey: string
}

const APP_ROW = "app"

async function readAppRow() {
  const [row] = await getDb()
    .select()
    .from(githubApp)
    .where(eq(githubApp.id, APP_ROW))
    .limit(1)
  return row ?? null
}

/** The app with its secrets opened; null while the platform admin has not created it. */
export async function loadApp(): Promise<LoadedApp | null> {
  const row = await readAppRow()
  if (!row) return null
  return {
    appId: row.appId,
    slug: row.slug,
    ownerLogin: row.ownerLogin,
    htmlUrl: row.htmlUrl,
    clientId: row.clientId,
    clientSecret: await decryptSecret(row.clientSecretEnc, "app-secrets"),
    privateKey: await decryptSecret(row.privateKeyEnc, "app-secrets"),
  }
}

export async function isAppConfigured() {
  return (await readAppRow()) !== null
}

export type ConvertedApp = {
  appId: number
  slug: string
  ownerLogin: string
  htmlUrl: string
  clientId: string
  clientSecret: string
  privateKey: string
  webhookSecret: string | null
}

/** Stores what GitHub returned for the manifest, secrets encrypted. */
export async function saveApp(app: ConvertedApp, createdByUserId: string) {
  const values = {
    appId: app.appId,
    slug: app.slug,
    ownerLogin: app.ownerLogin,
    htmlUrl: app.htmlUrl,
    clientId: app.clientId,
    clientSecretEnc: await encryptSecret(app.clientSecret, "app-secrets"),
    privateKeyEnc: await encryptSecret(app.privateKey, "app-secrets"),
    webhookSecretEnc: app.webhookSecret
      ? await encryptSecret(app.webhookSecret, "app-secrets")
      : null,
    createdByUserId,
    updatedAt: new Date(),
  }
  // A second creation (a stale tab) must not replace a working app.
  const [saved] = await getDb()
    .insert(githubApp)
    .values({ id: APP_ROW, ...values })
    .onConflictDoNothing()
    .returning({ id: githubApp.id })
  return saved !== undefined
}

export async function readAppConfig(): Promise<GithubAppConfig | null> {
  const row = await readAppRow()
  if (!row) return null
  return {
    appId: row.appId,
    slug: row.slug,
    ownerLogin: row.ownerLogin,
    htmlUrl: row.htmlUrl,
    // The owner's type is not kept: the app's public page links to its settings for its owner.
    settingsUrl: `${githubWebUrl()}/settings/apps/${row.slug}`,
    createdAt: row.createdAt.toISOString(),
  }
}
