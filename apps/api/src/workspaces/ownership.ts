import { and, eq, or } from "drizzle-orm"

import { recordAudit, snapshotOf } from "../audit/record"
import { members, users, workspaces } from "../db/schema"
import { ApiError } from "../http/errors"
import {
  findOldestWorkspaceId,
  repairActiveWorkspace,
  type Executor,
} from "./db"
import {
  BASIC_ACCESS,
  loadOneMemberAccess,
  writeMemberAccess,
} from "./member-access"
import type { AuditActor } from "./member-changes"
import { hasOwnerRole } from "./permissions"
import { accessSnapshot } from "./member-audit"
import { ACCESS_PRESETS, MEMBER_ROLE, OWNER_ROLE, presetOf } from "./shared"

/**
 * What happens to the previous owner: they stay as a member with every
 * permission ("full"), or leave the workspace ("leave").
 */
export type OwnershipAfter = { type: "full" } | { type: "leave" }

/**
 * Hands a workspace to another member inside the caller's transaction. Both
 * member rows are locked, so two transfers (or a transfer and a removal)
 * cannot interleave and leave the workspace with no owner or two.
 */
export async function transferOwnership(
  tx: Executor,
  input: {
    organizationId: string
    currentUserId: string
    /** Who is asking, for the audit log; the owner themselves in practice. */
    actor: AuditActor
    targetMemberId: string
    after: OwnershipAfter
  }
) {
  const { organizationId, currentUserId, actor, targetMemberId, after } = input

  const locked = await tx
    .select({
      id: members.id,
      userId: members.userId,
      role: members.role,
      createdAt: members.createdAt,
    })
    .from(members)
    .where(
      and(
        eq(members.organizationId, organizationId),
        or(eq(members.userId, currentUserId), eq(members.id, targetMemberId))
      )
    )
    // Same lock order as member changes, so they cannot deadlock.
    .orderBy(members.id)
    .for("update")

  const current = locked.find((row) => row.userId === currentUserId)
  if (!current || !hasOwnerRole(current.role)) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only the owner can transfer the workspace"
    )
  }

  const target = locked.find((row) => row.id === targetMemberId)
  if (!target) throw new ApiError(404, "NOT_FOUND", "Member not found")
  if (target.userId === currentUserId) {
    throw new ApiError(
      400,
      "CANNOT_TRANSFER_TO_SELF",
      "Pick another member to receive the workspace"
    )
  }

  const targetAccess = await loadOneMemberAccess(tx, organizationId, target.id)

  await tx
    .update(members)
    .set({ role: OWNER_ROLE })
    .where(eq(members.id, target.id))
  // The owner holds everything by being the owner; no stored access remains.
  await writeMemberAccess(tx, organizationId, target.id, BASIC_ACCESS)

  if (after.type === "full") {
    await tx
      .update(members)
      .set({ role: MEMBER_ROLE })
      .where(eq(members.id, current.id))
    await writeMemberAccess(tx, organizationId, current.id, ACCESS_PRESETS.full)
  } else {
    await tx.delete(members).where(eq(members.id, current.id))
    await repairActiveWorkspace(tx, organizationId, currentUserId)
  }

  const [person] = await tx
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, target.userId))
  await recordAudit(tx, {
    organizationId,
    actor,
    action: "workspace.transfer",
    target: { id: target.userId, label: person?.name ?? "" },
    details:
      after.type === "full" ? { accessPreset: "full" } : { note: "left" },
    // The two positions that changed hands; a member who left is `removed`.
    snapshot: {
      before: {
        members: [
          { id: current.id, userId: current.userId, role: current.role },
          {
            id: target.id,
            userId: target.userId,
            role: target.role,
            access: accessSnapshot(targetAccess),
          },
        ],
      },
      after: {
        members: [
          after.type === "full"
            ? {
                id: current.id,
                userId: current.userId,
                role: MEMBER_ROLE,
                access: accessSnapshot(ACCESS_PRESETS.full),
              }
            : { id: current.id, userId: current.userId, removed: true },
          { id: target.id, userId: target.userId, role: OWNER_ROLE },
        ],
      },
    },
  })
  if (after.type === "leave") {
    await recordAudit(tx, {
      organizationId,
      actor,
      action: "member.leave",
      details: { accessPreset: "full" },
      snapshot: { before: snapshotOf(current) },
    })
  }
}

/** Locks one membership row; undefined when the user is not in the workspace. */
async function lockMembership(
  tx: Executor,
  organizationId: string,
  userId: string
) {
  const [row] = await tx
    .select({
      id: members.id,
      userId: members.userId,
      role: members.role,
      createdAt: members.createdAt,
    })
    .from(members)
    .where(
      and(
        eq(members.organizationId, organizationId),
        eq(members.userId, userId)
      )
    )
    .for("update")
  return row
}

/**
 * Deletes a workspace after re-checking, under the membership lock, that the
 * caller still owns it: a transfer that committed since the route's first
 * read must not let the former owner delete the new owner's workspace.
 */
export async function deleteWorkspaceAsOwner(
  tx: Executor,
  organizationId: string,
  userId: string
) {
  const membership = await lockMembership(tx, organizationId, userId)
  if (!membership || !hasOwnerRole(membership.role)) {
    throw new ApiError(403, "FORBIDDEN", "Only the owner can do this")
  }
  await deleteWorkspace(tx, organizationId)
}

/**
 * Removes a non-owner's own membership and repairs every session of theirs
 * that had the workspace active. Returns the workspace they land in next.
 */
export async function leaveWorkspace(
  tx: Executor,
  organizationId: string,
  actor: AuditActor
) {
  const userId = actor.id
  const membership = await lockMembership(tx, organizationId, userId)
  if (!membership) {
    throw new ApiError(400, "NO_ACTIVE_WORKSPACE", "No active workspace")
  }
  if (hasOwnerRole(membership.role)) {
    throw new ApiError(
      403,
      "OWNER_CANNOT_LEAVE",
      "Transfer the workspace before leaving it"
    )
  }

  const access = await loadOneMemberAccess(tx, organizationId, membership.id)
  await tx.delete(members).where(eq(members.id, membership.id))
  await repairActiveWorkspace(tx, organizationId, userId)
  await recordAudit(tx, {
    organizationId,
    actor,
    action: "member.leave",
    details: { accessPreset: presetOf(access) },
    snapshot: { before: snapshotOf(membership) },
  })
  return findOldestWorkspaceId(tx, userId)
}

/**
 * Deletes a workspace with everything in it (members, invitations and access
 * cascade) and moves any session that had it active to another workspace.
 */
export async function deleteWorkspace(tx: Executor, organizationId: string) {
  await tx.delete(workspaces).where(eq(workspaces.id, organizationId))
  await repairActiveWorkspace(tx, organizationId)
}
