import { and, asc, desc, eq, gt, sql } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"

import { actorOf } from "../audit/record"
import { getDb } from "../db"
import {
  invitations,
  memberAccess,
  memberProjects,
  members,
  users,
  workspaces,
} from "../db/schema"
import { jsonBody } from "../http/validate"
import {
  publishFromRequest,
  publishRevoke,
  publishUsersFromRequest,
} from "../realtime/publish"
import { requirePermission, type WorkspaceEnv } from "./context"
import { ownerLabelOf } from "./db"
import { accessFromRow, BASIC_ACCESS } from "./member-access"
import {
  changeMemberAccess,
  changeMemberProjects,
  removeMember,
} from "./member-changes"
import { canSeeMemberEmails, visibleEmail } from "./member-emails"
import { hasOwnerRole } from "./permissions"
import {
  ACCESS_PRESETS,
  canGrant,
  presetOrBasic,
  PERMISSION_RESOURCES,
  sanitizePermissions,
  type MemberAccess,
} from "./shared"

/** The catalog has a handful of resources; anything beyond is noise to drop. */
const MAX_PERMISSION_RESOURCES = PERMISSION_RESOURCES.length
const permissionsField = z
  .record(z.string().max(50), z.array(z.string().max(50)).max(20))
  .refine((value) => Object.keys(value).length <= MAX_PERMISSION_RESOURCES, {
    message: `At most ${MAX_PERMISSION_RESOURCES} resources`,
  })

const accessBody = z.object({
  permissions: permissionsField,
})

const projectsBody = z.strictObject({
  allProjects: z.boolean(),
  projectIds: z.array(z.string().min(1).max(64)).max(500),
})

/** One row of the member list, with the stored access when it was asked for. */
type MemberListRow = {
  id: string
  userId: string
  role: string
  createdAt: Date
  name: string
  email: string
  image: string | null
  ownerLabel: string
  stored: MemberAccess | undefined
  /** The projects they are limited to; null when they see every project. */
  projectIds: string[] | null
}

/**
 * The members, their people, the owner's label and (everyone's for whoever
 * may read them, else the caller's own) the stored access: ONE
 * statement instead of one per table. The owner label is an uncorrelated
 * scalar subquery (read once), so it rides on the rows.
 */
async function loadMemberList(
  organizationId: string,
  access: "all" | { ownId: string }
): Promise<MemberListRow[]> {
  const db = getDb()
  const columns = {
    id: members.id,
    userId: members.userId,
    role: members.role,
    createdAt: members.createdAt,
    name: users.name,
    email: users.email,
    image: users.image,
    ownerLabel: sql<
      string | null
    >`(select ${workspaces.ownerRoleLabel} from ${workspaces} where ${workspaces.id} = ${organizationId})`,
  }
  // Everyone's stored access for those who may read it, else only the
  // caller's own: the join is narrowed to their member id, so the rest read
  // as null. Same statement either way.
  const rows = await db
    .select({
      ...columns,
      permissions: memberAccess.permissions,
      projectIds: memberProjects.projectIds,
    })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .leftJoin(memberProjects, eq(memberProjects.memberId, members.id))
    .leftJoin(
      memberAccess,
      and(
        eq(memberAccess.memberId, members.id),
        access === "all" ? undefined : eq(memberAccess.memberId, access.ownId)
      )
    )
    .where(eq(members.organizationId, organizationId))
    .orderBy(asc(members.createdAt))

  return rows.map((row): MemberListRow => ({
    id: row.id,
    userId: row.userId,
    role: row.role,
    createdAt: row.createdAt,
    name: row.name,
    email: row.email,
    image: row.image,
    ownerLabel: ownerLabelOf(row.ownerLabel),
    stored:
      row.permissions !== null
        ? accessFromRow({ permissions: row.permissions })
        : undefined,
    projectIds: row.projectIds,
  }))
}

export const membersRoutes = new Hono<WorkspaceEnv>()
  .get("/", async (c) => {
    const workspace = c.var.workspace
    const { organizationId, memberId, permissions, projectScope } = workspace
    // Only people who manage members or invitations read real addresses.
    const reveal = canSeeMemberEmails(permissions)
    // Whoever may change access reads everyone's; the rest only their own.
    const readsAll = canGrant(permissions, { member: ["update"] })

    const [memberRows, invitationRows] = await Promise.all([
      loadMemberList(organizationId, readsAll ? "all" : { ownId: memberId }),
      getDb()
        .select({
          id: invitations.id,
          email: invitations.email,
          accessPreset: invitations.accessPreset,
          expiresAt: invitations.expiresAt,
          createdAt: invitations.createdAt,
          inviterName: users.name,
        })
        .from(invitations)
        .innerJoin(users, eq(users.id, invitations.inviterId))
        .where(
          and(
            eq(invitations.organizationId, organizationId),
            eq(invitations.status, "pending"),
            gt(invitations.expiresAt, new Date())
          )
        )
        .orderBy(desc(invitations.createdAt)),
    ])

    const accessOf = (member: MemberListRow) => {
      if (!readsAll && member.id !== memberId) return null
      // The owner holds everything and has no stored row.
      if (hasOwnerRole(member.role)) return ACCESS_PRESETS.full
      const stored = member.stored ?? BASIC_ACCESS
      return stored
    }

    return c.json({
      ownerLabel: memberRows[0]?.ownerLabel ?? ownerLabelOf(null),
      members: memberRows.map((member) => ({
        id: member.id,
        userId: member.userId,
        name: member.name,
        email: visibleEmail(member.email, {
          reveal,
          own: member.id === memberId,
        }),
        image: member.image,
        isOwner: hasOwnerRole(member.role),
        isMe: member.id === memberId,
        createdAt: member.createdAt,
        access: accessOf(member),
        // Only whoever reads everyone's access AND sees every project reads
        // which projects others see (a limited member would learn of projects
        // they do not see).
        projects:
          readsAll && projectScope === null && !hasOwnerRole(member.role)
            ? {
                allProjects: member.projectIds === null,
                projectIds: member.projectIds ?? [],
              }
            : null,
      })),
      invitations: invitationRows.map((invitation) => ({
        id: invitation.id,
        email: visibleEmail(invitation.email, { reveal }),
        preset: presetOrBasic(invitation.accessPreset),
        inviterName: invitation.inviterName,
        expiresAt: invitation.expiresAt,
        createdAt: invitation.createdAt,
      })),
    })
  })

  .put("/:memberId/access", jsonBody(accessBody), async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { member: ["update"] })

    const body = c.req.valid("json")
    const memberId = c.req.param("memberId")
    const saved = await getDb().transaction((tx) =>
      changeMemberAccess(tx, workspace, actorOf(c), memberId, {
        // Unknown keys are dropped here.
        permissions: sanitizePermissions(body.permissions),
      })
    )

    // The members list is the workspace's; what the change gives or takes
    // is only the target's own view of their rights (`current`).
    if (saved.changed) {
      void publishFromRequest(
        c,
        workspace.organizationId,
        ["members", "audit"],
        "workspace",
        [memberId]
      )
      void publishFromRequest(c, workspace.organizationId, ["workspace"], {
        userId: saved.targetUserId,
      })
      // Full access lifts the project limit and losing it brings it back:
      // their streams reconnect and read the projects they now see.
      if (saved.sightChanged) {
        void publishRevoke({
          workspaceId: workspace.organizationId,
          userId: saved.targetUserId,
        })
      }
    }
    return c.json({ access: saved.access })
  })

  // Which projects a member sees: every one, or only the ones listed.
  .put("/:memberId/projects", jsonBody(projectsBody), async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { member: ["update"] })

    const memberId = c.req.param("memberId")
    const saved = await getDb().transaction((tx) =>
      changeMemberProjects(
        tx,
        workspace,
        actorOf(c),
        memberId,
        c.req.valid("json")
      )
    )

    if (saved.changed) {
      void publishFromRequest(
        c,
        workspace.organizationId,
        ["members", "audit"],
        "workspace",
        [memberId]
      )
      // Their open streams end and reconnect with the new limit: the rail and
      // the page they are on refetch and lose what they no longer see.
      void publishRevoke({
        workspaceId: workspace.organizationId,
        userId: saved.targetUserId,
      })
    }
    return c.json({ projects: saved.access })
  })

  .delete("/:memberId", async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { member: ["delete"] })

    const removed = await getDb().transaction((tx) =>
      removeMember(tx, workspace, actorOf(c), c.req.param("memberId"))
    )

    // The removed person's streams end (their tabs reconnect, find the
    // workspace gone and recover), and their own lists lose the workspace.
    void publishRevoke({
      workspaceId: workspace.organizationId,
      userId: removed.userId,
    })
    void publishFromRequest(
      c,
      workspace.organizationId,
      ["members", "audit"],
      "workspace",
      [c.req.param("memberId")]
    )
    void publishUsersFromRequest(c, [removed.userId], ["workspaces", "session"])
    return c.json({ ok: true })
  })
