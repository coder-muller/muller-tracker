import { sql } from "drizzle-orm"
import {
  check,
  index,
  uniqueIndex,
  type AnyPgColumn,
  type AnyPgTable,
  type PgTableExtraConfigValue,
} from "drizzle-orm/pg-core"

import {
  ACCESS_PRESET_KEYS,
  MARK_PALETTES,
  MARK_SHAPES,
} from "../../workspaces/shared"
import { invitations, members, workspaces } from "./auth"

/**
 * The hand-written indexes and checks of the better-auth tables. They live
 * here, not in `auth.ts`, because `bun run auth:generate` rewrites that file
 * whole and would drop them (the next `db:generate` would then emit a
 * migration that removes them from the database).
 *
 * A pgTable takes its extra config only where it is declared, so this adds to
 * the tables `auth.ts` exports through the builder slot drizzle itself fills
 * (drizzle's `Symbol.for("drizzle:ExtraConfigBuilder")`). It is added to whatever the generator
 * emitted there, never replacing it. drizzle-kit loads this through
 * `schema/index.ts`, which imports it after `auth.ts`.
 */

/** `column in ('a', 'b')` for a check constraint over a closed list. */
const oneOf = (column: AnyPgColumn, values: readonly string[]) =>
  sql`${column} in (${sql.join(
    values.map((value) => sql.raw(`'${value}'`)),
    sql`, `
  )})`

type Builder<T> = (table: T) => PgTableExtraConfigValue[]

function addConstraints<T extends AnyPgTable>(table: T, build: Builder<T>) {
  const slot = Symbol.for("drizzle:ExtraConfigBuilder")
  const generated: unknown = Reflect.get(table, slot)
  Reflect.set(table, slot, (self: T) => [
    ...(typeof generated === "function"
      ? Object.values<PgTableExtraConfigValue>(generated(self))
      : []),
    ...build(self),
  ])
}

addConstraints(workspaces, (table) => [
  uniqueIndex("workspaces_slug_uidx").on(table.slug),
  check("workspaces_mark_shape_known", oneOf(table.markShape, MARK_SHAPES)),
  check(
    "workspaces_mark_palette_known",
    oneOf(table.markPalette, MARK_PALETTES)
  ),
])

addConstraints(members, (table) => [
  // One membership per person and workspace, whatever path created it.
  uniqueIndex("members_organizationId_userId_uidx").on(
    table.organizationId,
    table.userId
  ),
])

addConstraints(invitations, (table) => [
  index("invitations_lower_email_idx").on(sql`lower(${table.email})`),
  // One open invitation per address and workspace (emails are stored lowercase).
  uniqueIndex("invitations_pending_organizationId_email_uidx")
    .on(table.organizationId, sql`lower(${table.email})`)
    .where(sql`${table.status} = 'pending'`),
  check(
    "invitations_access_preset_known",
    oneOf(table.accessPreset, ACCESS_PRESET_KEYS)
  ),
])
