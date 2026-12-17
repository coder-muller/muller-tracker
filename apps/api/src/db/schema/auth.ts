import { relations, sql } from "drizzle-orm"
import {
  pgTable,
  text,
  bigint,
  timestamp,
  boolean,
  integer,
  index,
  uniqueIndex,
  check,
  type AnyPgColumn,
} from "drizzle-orm/pg-core"

import {
  ACCESS_PRESET_KEYS,
  DEFAULT_MARK_PALETTE,
  DEFAULT_MARK_SHAPE,
  MARK_PALETTES,
  MARK_SHAPES,
  type MarkPalette,
  type MarkShape,
} from "../../workspaces/shared"

/** `column in ('a', 'b')` for a check constraint over a closed list. */
const oneOf = (column: AnyPgColumn, values: readonly string[]) =>
  sql`${column} in (${sql.join(
    values.map((value) => sql.raw(`'${value}'`)),
    sql`, `
  )})`

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at")
    .$onUpdate(() => new Date())
    .notNull(),
  /**
   * better-auth admin plugin. `admin` is only ever set by hand in SQL; the
   * app has no route that grants it.
   */
  role: text("role"),
  banned: boolean("banned").default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires"),
})

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at")
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    activeOrganizationId: text("active_organization_id"),
    /** Admin plugin field; impersonation is disabled, so it stays null. */
    impersonatedBy: text("impersonated_by"),
  },
  (table) => [
    index("sessions_userId_idx").on(table.userId),
    index("sessions_activeOrganizationId_idx").on(table.activeOrganizationId),
  ]
)

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at")
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("accounts_userId_idx").on(table.userId)]
)

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at")
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)]
)

/**
 * Passkeys of the `@better-auth/passkey` plugin. `publicKey` is the base64 of
 * the COSE key and `transports` a comma-separated list, exactly as the plugin
 * writes them; `credentialID` is the base64url id the browser reports.
 */
export const passkeys = pgTable(
  "passkeys",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    createdAt: timestamp("created_at"),
    aaguid: text("aaguid"),
  },
  (table) => [
    index("passkeys_userId_idx").on(table.userId),
    uniqueIndex("passkeys_credentialID_idx").on(table.credentialID),
  ]
)

/** The better-auth organization, named `workspaces` (plugin `modelName`). */
export const workspaces = pgTable(
  "workspaces",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    logo: text("logo"),
    createdAt: timestamp("created_at").notNull(),
    metadata: text("metadata"),
    /** What the workspace calls its owner position; null reads as "Dono". */
    ownerRoleLabel: text("owner_role_label"),
    /** The drawn mark: a shape and a palette (see `MARK_SHAPES`). */
    markShape: text("mark_shape")
      .$type<MarkShape>()
      .default(DEFAULT_MARK_SHAPE)
      .notNull(),
    markPalette: text("mark_palette")
      .$type<MarkPalette>()
      .default(DEFAULT_MARK_PALETTE)
      .notNull(),
  },
  (table) => [
    uniqueIndex("workspaces_slug_uidx").on(table.slug),
    check("workspaces_mark_shape_known", oneOf(table.markShape, MARK_SHAPES)),
    check(
      "workspaces_mark_palette_known",
      oneOf(table.markPalette, MARK_PALETTES)
    ),
  ]
)

export const members = pgTable(
  "members",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").default("member").notNull(),
    createdAt: timestamp("created_at").notNull(),
  },
  (table) => [
    index("members_organizationId_idx").on(table.organizationId),
    index("members_userId_idx").on(table.userId),
    // One membership per person and workspace, whatever path created it.
    uniqueIndex("members_organizationId_userId_uidx").on(
      table.organizationId,
      table.userId
    ),
  ]
)

export const invitations = pgTable(
  "invitations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    /** What the person gets on accepting: "basic" or "full" (see `ACCESS_PRESETS`). */
    accessPreset: text("access_preset").default("basic").notNull(),
    status: text("status").default("pending").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("invitations_organizationId_idx").on(table.organizationId),
    index("invitations_email_idx").on(table.email),
    index("invitations_lower_email_idx").on(sql`lower(${table.email})`),
    index("invitations_inviterId_idx").on(table.inviterId),
    // One open invitation per address and workspace (emails are stored lowercase).
    uniqueIndex("invitations_pending_organizationId_email_uidx")
      .on(table.organizationId, sql`lower(${table.email})`)
      .where(sql`${table.status} = 'pending'`),
    check(
      "invitations_access_preset_known",
      oneOf(table.accessPreset, ACCESS_PRESET_KEYS)
    ),
  ]
)

export const rateLimits = pgTable("rate_limits", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
})

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  accounts: many(accounts),
  members: many(members),
  invitations: many(invitations),
  passkeys: many(passkeys),
}))

export const passkeysRelations = relations(passkeys, ({ one }) => ({
  users: one(users, {
    fields: [passkeys.userId],
    references: [users.id],
  }),
}))

export const sessionsRelations = relations(sessions, ({ one }) => ({
  users: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}))

export const accountsRelations = relations(accounts, ({ one }) => ({
  users: one(users, {
    fields: [accounts.userId],
    references: [users.id],
  }),
}))

export const workspacesRelations = relations(workspaces, ({ many }) => ({
  members: many(members),
  invitations: many(invitations),
}))

export const membersRelations = relations(members, ({ one }) => ({
  workspaces: one(workspaces, {
    fields: [members.organizationId],
    references: [workspaces.id],
  }),
  users: one(users, {
    fields: [members.userId],
    references: [users.id],
  }),
}))

export const invitationsRelations = relations(invitations, ({ one }) => ({
  workspaces: one(workspaces, {
    fields: [invitations.organizationId],
    references: [workspaces.id],
  }),
  users: one(users, {
    fields: [invitations.inviterId],
    references: [users.id],
  }),
}))
