import { and, eq } from "drizzle-orm"
import { createMiddleware } from "hono/factory"

import { getDb } from "../db"
import { memberAccess, memberProjects, members } from "../db/schema"
import { ApiError } from "../http/errors"
import type { SessionEnv } from "../http/session"
import type { Executor } from "./db"
import { hasOwnerRole } from "./permissions"
import { ALL_PROJECTS, type ProjectScope } from "./project-scope"
import {
  ALL_PERMISSIONS,
  canGrant,
  sanitizePermissions,
  type PermissionMap,
} from "./shared"

export type WorkspaceContext = {
  organizationId: string
  memberId: string
  isOwner: boolean
  /** What the caller may do in the workspace (everything for the owner). */
  permissions: PermissionMap
  /** The projects the caller sees: null for every project (see `ProjectScope`). */
  projectScope: ProjectScope
}

export type WorkspaceEnv = {
  Variables: SessionEnv["Variables"] & { workspace: WorkspaceContext }
}

/**
 * The membership row with what it holds, as ONE statement: the stored access
 * (nothing stored reads as "Básico"). Callers add their own `where`.
 */
function memberContextQuery(executor: Executor) {
  return executor
    .select({
      id: members.id,
      role: members.role,
      permissions: memberAccess.permissions,
      projectIds: memberProjects.projectIds,
    })
    .from(members)
    .leftJoin(memberAccess, eq(memberAccess.memberId, members.id))
    .leftJoin(memberProjects, eq(memberProjects.memberId, members.id))
}

type MemberContextRow = Awaited<ReturnType<typeof memberContextQuery>>[number]

const OWNER_CONTEXT = {
  isOwner: true,
  permissions: ALL_PERMISSIONS,
  projectScope: ALL_PROJECTS,
} as const

/**
 * The projects a member sees. Owners and members holding every permission
 * (the "Acesso total" preset, the workspace's admins) always see all; anyone
 * else sees all unless a `member_projects` row limits them.
 */
export function projectScopeOf(
  permissions: PermissionMap,
  projectIds: readonly string[] | null | undefined
): ProjectScope {
  if (canGrant(permissions, ALL_PERMISSIONS)) return ALL_PROJECTS
  return projectIds ?? ALL_PROJECTS
}

function contextFromRow(
  organizationId: string,
  member: { id: string; role: string },
  row: Pick<MemberContextRow, "permissions" | "projectIds"> | null
): WorkspaceContext {
  const base = { organizationId, memberId: member.id }
  if (hasOwnerRole(member.role)) return { ...base, ...OWNER_CONTEXT }

  const permissions = sanitizePermissions(row?.permissions)
  return {
    ...base,
    isOwner: false,
    permissions,
    projectScope: projectScopeOf(permissions, row?.projectIds),
  }
}

/**
 * What one member holds right now, read from the stored rows: the owner holds
 * everything (no query), anyone else what `member_access` says, in one
 * statement.
 */
export async function resolveMemberContext(
  executor: Executor,
  organizationId: string,
  member: { id: string; role: string }
): Promise<WorkspaceContext> {
  if (hasOwnerRole(member.role))
    return contextFromRow(organizationId, member, null)

  const [row] = await memberContextQuery(executor)
    .where(
      and(eq(members.id, member.id), eq(members.organizationId, organizationId))
    )
    .limit(1)
  return contextFromRow(organizationId, member, row ?? null)
}

/**
 * Resolves the caller's membership in their active workspace, in one statement. A
 * session whose active workspace is gone, or where they are no longer a member,
 * is treated as having none, so a stale session never acts on someone else's
 * workspace.
 */
export async function loadWorkspaceContext(
  userId: string,
  organizationId: string | null | undefined
): Promise<WorkspaceContext> {
  if (!organizationId) {
    throw new ApiError(400, "NO_ACTIVE_WORKSPACE", "No active workspace")
  }

  const [member] = await memberContextQuery(getDb())
    .where(
      and(
        eq(members.organizationId, organizationId),
        eq(members.userId, userId)
      )
    )
    .limit(1)

  if (!member)
    throw new ApiError(400, "NO_ACTIVE_WORKSPACE", "No active workspace")
  return contextFromRow(organizationId, member, member)
}

/** Needs `requireSession` first. */
export const requireWorkspace = createMiddleware<WorkspaceEnv>(
  async (c, next) => {
    const workspace = await loadWorkspaceContext(
      c.var.user.id,
      c.var.session.activeOrganizationId
    )
    c.set("workspace", workspace)
    await next()
  }
)

/** Throws FORBIDDEN unless the caller holds every listed action. */
export function requirePermission(
  workspace: WorkspaceContext,
  request: PermissionMap
) {
  if (!canGrant(workspace.permissions, request)) {
    throw new ApiError(403, "FORBIDDEN", "You are not allowed to do this")
  }
}

export function requireOwner(workspace: WorkspaceContext) {
  if (!workspace.isOwner) {
    throw new ApiError(403, "FORBIDDEN", "Only the owner can do this")
  }
}
