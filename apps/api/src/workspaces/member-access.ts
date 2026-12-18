import { and, eq, type SQL } from "drizzle-orm"

import { memberAccess } from "../db/schema"
import { ApiError } from "../http/errors"
import { anyOf, type Executor } from "./db"
import {
  ACCESS_PRESETS,
  ALL_PERMISSIONS,
  canGrant,
  diffPermissions,
  presetOf,
  sanitizePermissions,
  type MemberAccess,
  type PermissionMap,
} from "./shared"

function notGrantable(message: string) {
  return new ApiError(403, "PERMISSION_NOT_GRANTABLE", message)
}

/** What the actor of a privilege check holds. */
export type AccessHolder = {
  permissions: PermissionMap
}

/** Whether `holder` holds every permission of the catalog. */
export function holdsFullAccess(holder: AccessHolder) {
  return canGrant(holder.permissions, ALL_PERMISSIONS)
}

/**
 * The privilege rule for touching someone who holds `target` (removing them,
 * cancelling an invitation of theirs): nothing they hold may be above you.
 */
export function assertCanTouch(holder: AccessHolder, target: MemberAccess) {
  if (!canGrant(holder.permissions, target.permissions)) {
    throw notGrantable("You cannot touch someone with more access than yours")
  }
}

/**
 * Judges `actor` replacing `before` with `next` (the privilege rule, as a
 * diff against what is stored) and returns what to store. Unknown permission
 * keys are dropped, and every permission added or removed must be one the
 * actor holds.
 */
export function planMemberAccess(input: {
  actor: AccessHolder
  before: MemberAccess
  next: MemberAccess
}): MemberAccess {
  const permissions = sanitizePermissions(input.next.permissions)

  const { added, removed } = diffPermissions(
    sanitizePermissions(input.before.permissions),
    permissions
  )
  const touched: Record<string, string[]> = {}
  for (const entry of [...added, ...removed]) {
    const [resource = "", action = ""] = entry.split(".")
    touched[resource] = [...(touched[resource] ?? []), action]
  }
  if (!canGrant(input.actor.permissions, touched)) {
    throw notGrantable("You cannot grant or remove permissions you do not have")
  }

  return { permissions }
}

/** The access of a member with no row: "Básico". */
export const BASIC_ACCESS: MemberAccess = ACCESS_PRESETS.basic

/** A stored row as the access it stands for. */
export function accessFromRow(
  row: { permissions: unknown } | undefined
): MemberAccess {
  if (!row) return BASIC_ACCESS
  return { permissions: sanitizePermissions(row.permissions) }
}

/**
 * The stored access of the given members (or all of a workspace), by member
 * id. A member with no row reads as "Básico". The owner has no row either, so
 * callers settle the owner before using this.
 */
async function loadMemberAccess(
  executor: Executor,
  organizationId: string,
  memberIds?: readonly string[]
): Promise<Map<string, MemberAccess>> {
  if (memberIds?.length === 0) return new Map()
  return readMemberAccess(
    executor,
    and(
      eq(memberAccess.organizationId, organizationId),
      memberIds ? anyOf(memberAccess.memberId, memberIds) : undefined
    )
  )
}

/**
 * The stored access of memberships that may sit in different workspaces, in
 * one statement.
 */
export async function loadMembershipsAccess(
  executor: Executor,
  memberIds: readonly string[]
): Promise<Map<string, MemberAccess>> {
  if (memberIds.length === 0) return new Map()
  return readMemberAccess(executor, anyOf(memberAccess.memberId, memberIds))
}

async function readMemberAccess(executor: Executor, where: SQL | undefined) {
  const rows = await executor
    .select({
      memberId: memberAccess.memberId,
      permissions: memberAccess.permissions,
    })
    .from(memberAccess)
    .where(where)
  return new Map(rows.map((row) => [row.memberId, accessFromRow(row)]))
}

/** One member's stored access ("Básico" when none is stored). */
export async function loadOneMemberAccess(
  executor: Executor,
  organizationId: string,
  memberId: string
): Promise<MemberAccess> {
  const found = await loadMemberAccess(executor, organizationId, [memberId])
  return found.get(memberId) ?? BASIC_ACCESS
}

/**
 * Replaces a member's stored access. Call inside a transaction that holds the
 * member's row lock, so two saves of one member take turns. A basic access
 * removes the row, so the member reads as "Básico" again. An access with
 * nothing at all is NOT basic (Básico holds the agent keys): it keeps a row.
 */
export async function writeMemberAccess(
  tx: Executor,
  organizationId: string,
  memberId: string,
  access: MemberAccess
) {
  const { permissions } = access
  if (presetOf(access) === "basic") {
    await tx.delete(memberAccess).where(eq(memberAccess.memberId, memberId))
    return
  }
  await tx
    .insert(memberAccess)
    .values({ memberId, organizationId, permissions })
    .onConflictDoUpdate({
      target: memberAccess.memberId,
      set: { permissions, updatedAt: new Date() },
    })
}
