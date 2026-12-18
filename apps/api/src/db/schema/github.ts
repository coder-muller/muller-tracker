import { sql } from "drizzle-orm"
import {
  bigint,
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"

import { DEFAULT_MERGE_METHOD, MERGE_METHODS } from "../../github/shared"
import type { MergeMethod } from "../../github/shared"
import { users, workspaces } from "./auth"

/**
 * The platform's one GitHub App, made through GitHub's manifest flow by the
 * platform admin. Secrets are AES-256-GCM blobs (see `github/crypto.ts`);
 * nothing here is ever sent to a browser.
 */
export const githubApp = pgTable(
  "github_app",
  {
    /** Always "app": the table holds a single row. */
    id: text("id").primaryKey().default("app"),
    appId: bigint("app_id", { mode: "number" }).notNull(),
    slug: text("slug").notNull(),
    ownerLogin: text("owner_login").notNull(),
    htmlUrl: text("html_url").notNull(),
    clientId: text("client_id").notNull(),
    clientSecretEnc: text("client_secret_enc").notNull(),
    privateKeyEnc: text("private_key_enc").notNull(),
    webhookSecretEnc: text("webhook_secret_enc"),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [check("github_app_single_row", sql`${table.id} = 'app'`)]
)

/** One person's GitHub account (user-to-server tokens of the app, which expire). */
export const githubConnections = pgTable("github_connections", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  githubUserId: bigint("github_user_id", { mode: "number" }).notNull(),
  login: text("login").notNull(),
  avatarUrl: text("avatar_url"),
  accessTokenEnc: text("access_token_enc").notNull(),
  accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
  refreshTokenEnc: text("refresh_token_enc"),
  refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

/** The app installed on a GitHub account, linked to one workspace; also holds the workspace's merge method. */
export const githubInstallations = pgTable(
  "github_installations",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    installationId: bigint("installation_id", { mode: "number" }).notNull(),
    accountLogin: text("account_login").notNull(),
    accountType: text("account_type")
      .$type<"User" | "Organization">()
      .notNull(),
    repositorySelection: text("repository_selection")
      .$type<"all" | "selected">()
      .notNull(),
    mergeMethod: text("merge_method")
      .$type<MergeMethod>()
      .default(DEFAULT_MERGE_METHOD)
      .notNull(),
    installedByUserId: text("installed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("githubInstallations_installationId_idx").on(
      table.installationId
    ),
    check(
      "github_installations_merge_method_known",
      sql`${table.mergeMethod} in (${sql.join(
        MERGE_METHODS.map((method) => sql.raw(`'${method}'`)),
        sql`, `
      )})`
    ),
  ]
)
