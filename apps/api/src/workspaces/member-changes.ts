import { and, eq } from "drizzle-orm"

import {
  actorOf,
  recordAudit,
  snapshotDelta,
  snapshotOf,
} from "../audit/record"
import type { AuditChange } from "../audit/shared"
import { memberProjects, members, projects, users } from "../db/schema"
import { ApiError } from "../http/errors"
import {
  requirePermission,
  resolveMemberContext,
  type WorkspaceContext,
} from "./context"
import { anyOf, repairActiveWorkspace, type Executor } from "./db"
import {
  assertCanTouch,
  loadOneMemberAccess,
  planMemberAccess,
  writeMemberAccess,
} from "./member-access"
import { accessSnapshot } from "./member-audit"
import { hasOwnerRole } from "./permissions"
import {
  ALL_PERMISSIONS,
  canGrant,
  diffPermissions,
  presetOf,
  type MemberAccess,
} from "./shared"

export type AuditActor = ReturnType<typeof actorOf>

/**
 * Locks the caller's and the target's membership rows (always in id order, so
 * two requests cannot deadlock). The caller then judges everything from what
 * is stored now, read AFTER the lock (see `resolveMemberContext`): the route's
 * earlier read may be stale, and an ownership transfer or an access change
 * that committed in between would otherwise let the write leave the workspace
 * ownerless, change an owner or run on old privileges. The person's name and
 * email come with the lock (`of members` locks only the membership rows).
 *
 * Every write of a member's access takes the member's row first, so it also
 * serializes saves of one member's access.
 */
async function lockCallerAndTarget(
  tx: Executor,
  workspace: WorkspaceContext,
  targetMemberId: string
) {
  const rows = await tx
    .select({
      id: members.id,
      userId: members.userId,
      role: members.role,
      createdAt: members.createdAt,
      name: users.name,
      email: users.email,
    })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(
      and(
        eq(members.organizationId, workspace.organizationId),
        anyOf(members.id, [workspace.memberId, targetMemberId])
      )
    )
    .orderBy(members.id)
    .for("update", { of: members })

  const caller = rows.find((row) => row.id === workspace.memberId)
  if (!caller)
    throw new ApiError(400, "NO_ACTIVE_WORKSPACE", "No active workspace")
  const target = rows.find((row) => row.id === targetMemberId)
  if (!target) throw new ApiError(404, "NOT_FOUND", "Member not found")

  return {
    caller,
    target,
    targetName: target.name ?? "",
    targetEmail: target.email ?? "",
  }
}

/**
 * Replaces another member's permissions. The privilege
 * rule is judged as a diff against what is stored (see `planMemberAccess`),
 * under the locks above, and the change is audited in the same transaction.
 */
export async function changeMemberAccess(
  tx: Executor,
  workspace: WorkspaceContext,
  actor: AuditActor,
  targetMemberId: string,
  next: MemberAccess
) {
  const { caller, target, targetName } = await lockCallerAndTarget(
    tx,
    workspace,
    targetMemberId
  )
  // Independent reads, sent together (the connection runs them in order): the
  // caller's access now and the target's stored access.
  const [fresh, before] = await Promise.all([
    resolveMemberContext(tx, workspace.organizationId, caller),
    loadOneMemberAccess(tx, workspace.organizationId, targetMemberId),
  ])
  requirePermission(fresh, { member: ["update"] })

  if (target.id === workspace.memberId) {
    throw new ApiError(
      400,
      "CANNOT_EDIT_SELF",
      "You cannot change your own access"
    )
  }
  if (hasOwnerRole(target.role)) {
    throw new ApiError(
      400,
      "CANNOT_EDIT_OWNER",
      "The owner's access cannot be changed"
    )
  }

  const planned = planMemberAccess({ actor: fresh, before, next })

  const changes: AuditChange[] = []
  const { added, removed } = diffPermissions(
    before.permissions,
    planned.permissions
  )
  if (added.length > 0 || removed.length > 0) {
    changes.push({ field: "permissions", added, removed })
  }

  const delta = snapshotDelta(accessSnapshot(before), accessSnapshot(planned))
  if (!delta && changes.length === 0) {
    return {
      access: planned,
      changed: false,
      sightChanged: false,
      targetUserId: target.userId,
    }
  }

  await writeMemberAccess(tx, workspace.organizationId, target.id, planned)
  await recordAudit(tx, {
    organizationId: workspace.organizationId,
    actor,
    action: "member.access",
    target: { id: target.userId, label: targetName },
    details: { changes, accessPreset: presetOf(planned) },
    snapshot: delta,
  })
  return {
    access: planned,
    changed: true,
    // Full access lifts the project limit (and losing it brings it back).
    sightChanged:
      canGrant(before.permissions, ALL_PERMISSIONS) !==
      canGrant(planned.permissions, ALL_PERMISSIONS),
    targetUserId: target.userId,
  }
}

/** What a member sees: every project, or only these (by id). */
export type ProjectAccess = { allProjects: boolean; projectIds: string[] }

/** The stored project access of a member (no row: every project). */
async function loadProjectAccess(
  executor: Executor,
  memberId: string
): Promise<ProjectAccess> {
  const [row] = await executor
    .select({ projectIds: memberProjects.projectIds })
    .from(memberProjects)
    .where(eq(memberProjects.memberId, memberId))
    .limit(1)
  return row
    ? { allProjects: false, projectIds: row.projectIds }
    : { allProjects: true, projectIds: [] }
}

/**
 * Changes which projects a member sees. Same locks and checks as
 * `changeMemberAccess`. Owners and members with every permission always see
 * every project, so there is nothing to choose for them. Only someone who
 * sees every project may do it, so nobody grants (or silently drops) projects
 * they cannot see themselves.
 */
export async function changeMemberProjects(
  tx: Executor,
  workspace: WorkspaceContext,
  actor: AuditActor,
  targetMemberId: string,
  next: ProjectAccess
) {
  const { caller, target, targetName } = await lockCallerAndTarget(
    tx,
    workspace,
    targetMemberId
  )
  const [fresh, targetAccess, before, workspaceProjects] = await Promise.all([
    resolveMemberContext(tx, workspace.organizationId, caller),
    loadOneMemberAccess(tx, workspace.organizationId, targetMemberId),
    loadProjectAccess(tx, targetMemberId),
    tx
      .select({ id: projects.id, key: projects.key })
      .from(projects)
      .where(eq(projects.organizationId, workspace.organizationId)),
  ])
  requirePermission(fresh, { member: ["update"] })
  if (fresh.projectScope !== null) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only someone who sees every project can change project access"
    )
  }
  if (target.id === workspace.memberId) {
    throw new ApiError(
      400,
      "CANNOT_EDIT_SELF",
      "You cannot change your own access"
    )
  }
  if (
    hasOwnerRole(target.role) ||
    canGrant(targetAccess.permissions, ALL_PERMISSIONS)
  ) {
    throw new ApiError(
      400,
      "MEMBER_SEES_ALL_PROJECTS",
      "Owners and members with full access always see every project"
    )
  }
  // Nobody limits what someone with more permissions than themselves sees.
  if (!fresh.isOwner) assertCanTouch(fresh, targetAccess)

  const keyOf = new Map(workspaceProjects.map((row) => [row.id, row.key]))
  const wanted = [...new Set(next.projectIds)]
  if (!next.allProjects && wanted.some((id) => !keyOf.has(id))) {
    throw new ApiError(404, "NOT_FOUND", "Project not found")
  }
  const planned: ProjectAccess = next.allProjects
    ? { allProjects: true, projectIds: [] }
    : { allProjects: false, projectIds: wanted }

  const view = (access: ProjectAccess) => ({
    allProjects: access.allProjects,
    projects: access.projectIds
      .map((id) => keyOf.get(id) ?? id)
      .toSorted((a, b) => a.localeCompare(b)),
  })
  const delta = snapshotDelta(view(before), view(planned))
  if (!delta) {
    return { access: planned, changed: false, targetUserId: target.userId }
  }

  if (planned.allProjects) {
    await tx
      .delete(memberProjects)
      .where(eq(memberProjects.memberId, target.id))
  } else {
    await tx
      .insert(memberProjects)
      .values({
        memberId: target.id,
        organizationId: workspace.organizationId,
        projectIds: planned.projectIds,
      })
      .onConflictDoUpdate({
        target: memberProjects.memberId,
        set: { projectIds: planned.projectIds, updatedAt: new Date() },
      })
  }
  await recordAudit(tx, {
    organizationId: workspace.organizationId,
    actor,
    action: "member.projects",
    target: { id: target.userId, label: targetName },
    details: {
      note: planned.allProjects
        ? "Todos os projetos"
        : `${planned.projectIds.length} de ${keyOf.size} projetos`,
    },
    snapshot: delta,
  })
  return { access: planned, changed: true, targetUserId: target.userId }
}

export async function removeMember(
  tx: Executor,
  workspace: WorkspaceContext,
  actor: AuditActor,
  targetMemberId: string
) {
  const { caller, target, targetName, targetEmail } = await lockCallerAndTarget(
    tx,
    workspace,
    targetMemberId
  )
  const [fresh, access] = await Promise.all([
    resolveMemberContext(tx, workspace.organizationId, caller),
    loadOneMemberAccess(tx, workspace.organizationId, targetMemberId),
  ])
  requirePermission(fresh, { member: ["delete"] })

  if (hasOwnerRole(target.role)) {
    throw new ApiError(
      403,
      "CANNOT_CHANGE_OWNER",
      "The owner cannot be removed"
    )
  }
  // Leaving is POST /api/workspaces/leave; removing yourself here is a mistake.
  if (target.id === workspace.memberId) {
    throw new ApiError(
      403,
      "CANNOT_REMOVE_SELF",
      "You cannot remove yourself; leave the workspace instead"
    )
  }
  if (!fresh.isOwner) assertCanTouch(fresh, access)

  await tx.delete(members).where(eq(members.id, target.id))
  // The removed person's sessions must not keep pointing at this workspace (the
  // fallback workspace is read now that the membership is gone).
  await repairActiveWorkspace(tx, workspace.organizationId, target.userId)
  await recordAudit(tx, {
    organizationId: workspace.organizationId,
    actor,
    action: "member.remove",
    target: { id: target.userId, label: targetName },
    details: { accessPreset: presetOf(access) },
    // Enough to invite the person again and give them the same access.
    snapshot: {
      before: snapshotOf({
        id: target.id,
        userId: target.userId,
        role: target.role,
        createdAt: target.createdAt,
        user: { name: targetName, email: targetEmail },
        access: accessSnapshot(access),
      }),
    },
  })
  return { userId: target.userId }
}
