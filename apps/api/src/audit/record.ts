import { sql } from "drizzle-orm"

import { auditLog } from "../db/schema"
import type { SessionEnv } from "../http/session"
import type { Actor } from "../tasks/actor"
import { newId } from "../tasks/ids"
import type { AgentAvatar } from "../tasks/shared"
import type { Executor } from "../workspaces/db"
import type { MarkPalette, MarkShape } from "../workspaces/shared"
import type { AuditAction, AuditChange, AuditDetails } from "./shared"

export type AuditSnapshotInput = {
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
}

export type AuditInput = {
  organizationId: string
  /**
   * Null for system actions with no person behind them. An agent has no user
   * id of its own: it carries its key and look instead (see `auditActorOf`).
   */
  actor: {
    id: string | null
    name: string
    agent?: { keyId: string; avatar: AgentAvatar }
  } | null
  action: AuditAction
  target?: { id: string; label: string } | null
  details?: AuditDetails
  /** The data to keep: see `snapshotOf` and `snapshotDelta`. */
  snapshot?: AuditSnapshotInput | null
  /** The moment of the change: pass one value to every entry of a transaction. */
  at?: Date
}

/** The signed-in person behind a request. */
export function actorOf(c: { var: SessionEnv["Variables"] }) {
  return { id: c.var.user.id, name: c.var.user.name }
}

/** A task actor as the log keeps it: a person by id, an agent by key, the system by name. */
export function auditActorOf(actor: Actor): NonNullable<AuditInput["actor"]> {
  if (actor.type === "user") return { id: actor.userId, name: actor.name }
  if (actor.type === "agent") {
    return {
      id: null,
      name: actor.name,
      agent: { keyId: actor.keyId, avatar: actor.avatar },
    }
  }
  return { id: null, name: actor.name }
}

const json = (value: unknown) =>
  value === null ? sql`null::jsonb` : sql`${JSON.stringify(value)}::jsonb`

/**
 * Appends one entry. Run it in the transaction of the change it describes so
 * an entry exists exactly when its change does.
 */
export async function recordAudit(executor: Executor, input: AuditInput) {
  const at = input.at ?? new Date()
  // Time-ordered, and never backwards in this process: entries of one
  // transaction (same millisecond) keep the order they were written in.
  const id = newId(at.getTime())
  const row = {
    id,
    organizationId: input.organizationId,
    actorId: input.actor?.id ?? null,
    actorName: input.actor?.name ?? null,
    actorKeyId: input.actor?.agent?.keyId ?? null,
    actorAvatar: input.actor?.agent?.avatar ?? null,
    action: input.action,
    targetId: input.target?.id ?? null,
    targetLabel: input.target?.label ?? null,
    details: input.details ?? {},
    // Set here, not by `now()`: Postgres keeps microseconds, a JS Date only
    // milliseconds, so a cursor built from a row would skip its neighbours.
    createdAt: at,
  }

  const before = input.snapshot?.before ?? null
  const after = input.snapshot?.after ?? null
  if (before === null && after === null) {
    await executor.insert(auditLog).values(row)
    return
  }

  // One statement, so an entry never exists without its snapshot even when
  // the caller passed a plain connection instead of a transaction.
  await executor.execute(sql`
    with e as (
      insert into audit_log (
        id, organization_id, actor_id, actor_name, actor_key_id, actor_avatar,
        action, target_id, target_label, details, created_at
      ) values (
        ${row.id}, ${row.organizationId}, ${row.actorId}, ${row.actorName},
        ${row.actorKeyId},
        ${row.actorAvatar ? JSON.stringify(row.actorAvatar) : null}::jsonb,
        ${row.action}, ${row.targetId}, ${row.targetLabel},
        ${JSON.stringify(row.details)}::jsonb,
        ${row.createdAt.toISOString()}::timestamptz
      ) returning id
    )
    insert into audit_snapshot (audit_id, before, after)
    select id, ${json(before)}, ${json(after)} from e
  `)
}

/** Dates as ISO strings, recursively, so a snapshot is plain JSON. */
function normalizeJson(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map(normalizeJson)
  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      result[key] = normalizeJson(item)
    }
    return result
  }
  return value
}

/**
 * A full record as a compact snapshot: dates as ISO strings, null and
 * undefined keys dropped and `organizationId` (the entry already has it) left
 * out.
 */
export function snapshotOf(
  row: Record<string, unknown>
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    if (value === null || value === undefined) continue
    if (key === "organizationId") continue
    result[key] = normalizeJson(value)
  }
  return result
}

/**
 * Only the top-level fields whose value differs, both sides. Nulls are kept
 * (a change to null matters). `updatedAt`, `createdAt` and `organizationId`
 * never count. Null when nothing changed.
 */
export function snapshotDelta(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  ignore: readonly string[] = []
): AuditSnapshotInput | null {
  const skipped = new Set([
    "updatedAt",
    "createdAt",
    "organizationId",
    ...ignore,
  ])
  const from: Record<string, unknown> = {}
  const to: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (skipped.has(key)) continue
    const a = normalizeJson(before[key]) ?? null
    const b = normalizeJson(after[key]) ?? null
    if (JSON.stringify(a) === JSON.stringify(b)) continue
    from[key] = a
    to[key] = b
  }
  if (Object.keys(from).length === 0) return null
  return { before: from, after: to }
}

/** The name, logo and mark changes of a workspace update; `next` holds only the sent fields. */
export function workspaceUpdateChanges(
  current: {
    name: string
    logo: string | null
    markShape: MarkShape
    markPalette: MarkPalette
  },
  next: {
    name?: string | null
    logo?: string | null
    markShape?: MarkShape | undefined
    markPalette?: MarkPalette | undefined
  }
): AuditChange[] {
  const changes: AuditChange[] = []
  if (next.name != null && next.name !== current.name) {
    changes.push({ field: "name", from: current.name, to: next.name })
  }
  const logo = next.logo === undefined ? undefined : next.logo || null
  if (logo !== undefined && logo !== (current.logo || null)) {
    changes.push({ field: "logo", from: current.logo || null, to: logo })
  }
  // The mark's halves are edited as one: a single change, whichever moved.
  const shape = next.markShape ?? current.markShape
  const palette = next.markPalette ?? current.markPalette
  if (shape !== current.markShape || palette !== current.markPalette) {
    changes.push({
      field: "mark",
      from: { shape: current.markShape, palette: current.markPalette },
      to: { shape, palette },
    })
  }
  return changes
}
