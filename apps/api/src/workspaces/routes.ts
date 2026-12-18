import { eq } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"

import { proofOf, withProof } from "../account/passkey-confirmation"
import { consumeConfirmation } from "../account/passkey-store"
import { actorOf, recordAudit, snapshotDelta } from "../audit/record"
import { auditRoutes } from "../audit/routes"
import { githubTaskRoutes } from "../github/task-routes"
import { githubWorkspaceRoutes } from "../github/workspace-routes"
import { agentsRoutes } from "../tasks/agents-routes"
import { projectsRoutes } from "../tasks/projects-routes"
import { tasksRoutes } from "../tasks/routes"
import { getDb } from "../db"
import { workspaces } from "../db/schema"
import { ApiError } from "../http/errors"
import { deleteOwnedImages } from "../images/cleanup"
import { requireSession } from "../http/session"
import { jsonBody } from "../http/validate"
import { memberUserIds, pendingInviteeIds } from "../realtime/audience"
import {
  publishFromRequest,
  publishRevoke,
  publishUsersFromRequest,
} from "../realtime/publish"
import { requireOwner, requireWorkspace, type WorkspaceEnv } from "./context"
import { findOldestWorkspaceId, ownerLabelOf } from "./db"
import { logoRoutes } from "./logo-routes"
import { invitationsRoutes } from "./invitations-routes"
import { membersRoutes } from "./members-routes"
import {
  deleteWorkspaceAsOwner,
  leaveWorkspace,
  transferOwnership,
} from "./ownership"
import { findWorkspaceMember } from "./queries"
import {
  markOf,
  OWNER_LABEL_MAX,
  OWNER_LABEL_MIN,
  OWNER_ROLE_LABEL,
} from "./shared"
import { requireSameWorkspace } from "./workspace-header"

const ownerLabelBody = z.object({
  label: z.string().trim().min(OWNER_LABEL_MIN).max(OWNER_LABEL_MAX),
})

const deleteBody = withProof({
  confirmName: z.string().max(200),
})

const transferBody = withProof({
  memberId: z.string().min(1).max(100),
  after: z.discriminatedUnion("type", [
    z.object({ type: z.literal("full") }),
    z.object({ type: z.literal("leave") }),
  ]),
})

async function loadWorkspace(organizationId: string) {
  const [workspace] = await getDb()
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      logo: workspaces.logo,
      markShape: workspaces.markShape,
      markPalette: workspaces.markPalette,
      ownerRoleLabel: workspaces.ownerRoleLabel,
      createdAt: workspaces.createdAt,
    })
    .from(workspaces)
    .where(eq(workspaces.id, organizationId))
    .limit(1)
  if (!workspace)
    throw new ApiError(400, "NO_ACTIVE_WORKSPACE", "No active workspace")
  return workspace
}

/** Everything under /api/workspaces: a session and an active workspace are required. */
export const workspacesRoutes = new Hono<WorkspaceEnv>()
  .use(requireSession)
  .use(requireSameWorkspace)
  .use(requireWorkspace)

  .get("/current", async (c) => {
    const workspace = c.var.workspace
    const { ownerRoleLabel, markShape, markPalette, ...current } =
      await loadWorkspace(workspace.organizationId)

    return c.json({
      // What the workspace calls its owner ("Dono" until it renames it).
      workspace: {
        ...current,
        mark: markOf({ markShape, markPalette }),
        ownerLabel: ownerLabelOf(ownerRoleLabel),
      },
      me: {
        memberId: workspace.memberId,
        isOwner: workspace.isOwner,
        permissions: workspace.permissions,
        /** Whether they see every project (nothing limits them). */
        seesAllProjects: workspace.projectScope === null,
      },
    })
  })

  // Only the owner names the owner's position; nobody else holds it.
  .patch("/owner-label", jsonBody(ownerLabelBody), async (c) => {
    const workspace = c.var.workspace
    requireOwner(workspace)

    const { label } = c.req.valid("json")
    const db = getDb()
    const current = await loadWorkspace(workspace.organizationId)
    const before = ownerLabelOf(current.ownerRoleLabel)
    // The default name is stored as null, so it keeps following the default.
    const stored = label === OWNER_ROLE_LABEL ? null : label
    await db.transaction(async (tx) => {
      await tx
        .update(workspaces)
        .set({ ownerRoleLabel: stored })
        .where(eq(workspaces.id, workspace.organizationId))
      if (label !== before) {
        await recordAudit(tx, {
          organizationId: workspace.organizationId,
          actor: actorOf(c),
          action: "workspace.update",
          target: { id: current.id, label: current.name },
          details: { changes: [{ field: "label", from: before, to: label }] },
          snapshot: snapshotDelta(
            { ownerLabel: before },
            { ownerLabel: label }
          ),
        })
      }
    })

    // The label shows in the workspace's data and in the members list.
    void publishFromRequest(
      c,
      workspace.organizationId,
      label === before
        ? ["workspace", "members"]
        : ["workspace", "members", "audit"]
    )
    return c.json({ ownerLabel: label })
  })

  .delete("/current", jsonBody(deleteBody), async (c) => {
    const workspace = c.var.workspace
    requireOwner(workspace)

    const { confirmName, ...proofFields } = c.req.valid("json")
    const current = await loadWorkspace(workspace.organizationId)
    // Typing the name is checked before the code is spent.
    if (confirmName.trim() !== current.name) {
      throw new ApiError(400, "NAME_MISMATCH", "The name does not match")
    }

    await consumeConfirmation({
      userId: c.var.user.id,
      action: "delete-workspace",
      proof: proofOf(proofFields),
    })

    // Who loses it, read before it is gone: its members, and the people with
    // an invitation to it in their inbox.
    const [people, invitees] = await Promise.all([
      memberUserIds(workspace.organizationId),
      pendingInviteeIds({ workspaceId: workspace.organizationId }),
    ])

    const db = getDb()
    await db.transaction((tx) =>
      deleteWorkspaceAsOwner(tx, workspace.organizationId, c.var.user.id)
    )

    await deleteOwnedImages({ workspaceIds: [workspace.organizationId] })

    // Everyone in the workspace, the owner included, loses it.
    void publishRevoke({ workspaceId: workspace.organizationId })
    void publishUsersFromRequest(c, people, ["workspaces", "session"])
    void publishUsersFromRequest(c, invitees, ["invitations"])
    return c.json({
      nextWorkspaceId: await findOldestWorkspaceId(db, c.var.user.id),
    })
  })

  // Replaces better-auth's /organization/leave (disabled), which would leave
  // the session pointing at a workspace the person no longer belongs to.
  .post("/leave", async (c) => {
    const workspace = c.var.workspace
    const nextWorkspaceId = await getDb().transaction((tx) =>
      leaveWorkspace(tx, workspace.organizationId, actorOf(c))
    )
    void publishRevoke({
      workspaceId: workspace.organizationId,
      userId: c.var.user.id,
    })
    // The member list changed for those who stay, and my other tabs and
    // devices lose the workspace from their lists.
    void publishFromRequest(c, workspace.organizationId, ["members", "audit"])
    void publishUsersFromRequest(c, [c.var.user.id], ["workspaces", "session"])
    return c.json({ nextWorkspaceId })
  })

  .post("/transfer-ownership", jsonBody(transferBody), async (c) => {
    const workspace = c.var.workspace
    requireOwner(workspace)

    const { memberId, after, ...proofFields } = c.req.valid("json")

    // Cheap checks first, so a typo does not burn the code.
    const target = await findWorkspaceMember(workspace.organizationId, memberId)
    if (!target) throw new ApiError(404, "NOT_FOUND", "Member not found")
    if (target.id === workspace.memberId) {
      throw new ApiError(
        400,
        "CANNOT_TRANSFER_TO_SELF",
        "Pick another member to receive the workspace"
      )
    }

    await consumeConfirmation({
      userId: c.var.user.id,
      action: "transfer-ownership",
      proof: proofOf(proofFields),
    })

    const db = getDb()
    await db.transaction((tx) =>
      transferOwnership(tx, {
        organizationId: workspace.organizationId,
        currentUserId: c.var.user.id,
        actor: actorOf(c),
        targetMemberId: target.id,
        after,
      })
    )

    const left = after.type === "leave"
    if (left) {
      void publishRevoke({
        workspaceId: workspace.organizationId,
        userId: c.var.user.id,
      })
    }
    // Both roles moved: the list changes for everyone, and the rights
    // (`current`) of the new owner and of me. The two of them also see the
    // workspaces they own change (the delete-account plan).
    void publishFromRequest(c, workspace.organizationId, ["members", "audit"])
    void publishFromRequest(c, workspace.organizationId, ["workspace"], {
      userId: target.userId,
    })
    if (!left) {
      void publishFromRequest(
        c,
        workspace.organizationId,
        ["workspace"],
        "actor"
      )
    }
    void publishUsersFromRequest(c, [target.userId], ["workspaces"])
    void publishUsersFromRequest(
      c,
      [c.var.user.id],
      left ? ["workspaces", "session"] : ["workspaces"]
    )
    return c.json({
      left,
      nextWorkspaceId: left
        ? await findOldestWorkspaceId(db, c.var.user.id)
        : null,
    })
  })

  .route("/members", membersRoutes)
  .route("/invitations", invitationsRoutes)
  .route("/logo", logoRoutes)
  .route("/audit", auditRoutes)
  .route("/projects", projectsRoutes)
  .route("/tasks", tasksRoutes)
  .route("/tasks", githubTaskRoutes)
  .route("/github", githubWorkspaceRoutes)
  .route("/agents", agentsRoutes)
