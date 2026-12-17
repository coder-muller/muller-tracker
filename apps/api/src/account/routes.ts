import { and, asc, eq, gt, inArray, sql } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"

import { actorOf, recordAudit, snapshotOf } from "../audit/record"
import { auth } from "../auth/server"
import { getDb } from "../db"
import { invitations, members, passkeys, workspaces, users } from "../db/schema"
import { ApiError } from "../http/errors"
import { deleteOwnedImages } from "../images/cleanup"
import { requireSession, type SessionEnv } from "../http/session"
import { jsonBody } from "../http/validate"
import {
  memberUserIds,
  pendingInviteeIds,
  workspaceIdsOf,
} from "../realtime/audience"
import {
  publishChange,
  publishRevoke,
  publishRevokeUser,
  publishUserChange,
  publishUsersFromRequest,
} from "../realtime/publish"
import { loadMembershipsAccess } from "../workspaces/member-access"
import { deleteWorkspace, transferOwnership } from "../workspaces/ownership"
import { ACCESS_PRESETS, markOf, presetOf } from "../workspaces/shared"
import { CONFIRMATION_ACTIONS } from "./confirmation-code"
import { issueConfirmationCode } from "./confirmation-store"
import { photoRoutes } from "./photo-routes"
import {
  createPasskeyGrant,
  consumeConfirmation,
  issuePasskeyChallenge,
} from "./passkey-store"
import { proofOf, withProof } from "./passkey-confirmation"
import { ownedMemberships, purgeUser } from "./user-removal"
import { mapUserInvitations, type UserInvitationRow } from "./user-invitations"

const MAX_PLAN_ITEMS = 100

const codeBody = z.object({ action: z.enum(CONFIRMATION_ACTIONS) })

const deleteAccountBody = withProof({
  plan: z
    .array(
      z.discriminatedUnion("action", [
        z.object({
          workspaceId: z.string().min(1).max(100),
          action: z.literal("transfer"),
          memberId: z.string().min(1).max(100),
        }),
        z.object({
          workspaceId: z.string().min(1).max(100),
          action: z.literal("delete"),
        }),
      ])
    )
    .max(MAX_PLAN_ITEMS),
})

/** Proof of "delete-passkey": the emailed code, or a passkey on file. */
const deletePasskeyBody = withProof({})

/** Proof of "add-passkey": the emailed code, or a passkey already on file. */
const passkeyGrantBody = withProof({})

export const accountRoutes = new Hono<SessionEnv>()
  .use(requireSession)
  .route("/photo", photoRoutes)

  .post("/confirmation-code", jsonBody(codeBody), async (c) => {
    const { action } = c.req.valid("json")
    const result = await issueConfirmationCode({
      userId: c.var.user.id,
      email: c.var.user.email,
      action,
    })
    return c.json(result)
  })

  /**
   * Asks the user's passkeys to confirm `action`: the options go to
   * `startAuthentication`, and the signed result comes back as the `passkey`
   * proof of the action itself.
   */
  .post("/passkey-challenge", jsonBody(codeBody), async (c) => {
    const { action } = c.req.valid("json")
    const options = await issuePasskeyChallenge({
      userId: c.var.user.id,
      action,
    })
    return c.json({ options })
  })

  /**
   * Confirms "add-passkey" and lets THIS session register one passkey for a
   * few minutes (the better-auth hooks check the grant).
   */
  .post("/passkey-grant", jsonBody(passkeyGrantBody), async (c) => {
    await consumeConfirmation({
      userId: c.var.user.id,
      action: "add-passkey",
      proof: proofOf(c.req.valid("json")),
    })
    return c.json(await createPasskeyGrant(c.var.session.id))
  })

  /**
   * Removes one of the caller's passkeys after confirming "delete-passkey"
   * (better-auth's own /passkey/delete-passkey is closed: it only needed a
   * session). The passkey must be the caller's before the proof is spent.
   */
  .delete("/passkeys/:id", jsonBody(deletePasskeyBody), async (c) => {
    const userId = c.var.user.id
    const id = c.req.param("id")
    const db = getDb()

    const [owned] = await db
      .select({ id: passkeys.id })
      .from(passkeys)
      .where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)))
      .limit(1)
    if (!owned) {
      throw new ApiError(404, "PASSKEY_NOT_FOUND", "Passkey not found")
    }

    await consumeConfirmation({
      userId,
      action: "delete-passkey",
      proof: proofOf(c.req.valid("json")),
    })

    await db
      .delete(passkeys)
      .where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)))
    void publishUsersFromRequest(c, [userId], ["security"])
    return c.json({ ok: true })
  })

  /** The signed-in user's pending, unexpired invitations (the inbox). */
  .get("/invitations", async (c) => {
    const db = getDb()
    const rows: UserInvitationRow[] = await db
      .select({
        id: invitations.id,
        accessPreset: invitations.accessPreset,
        expiresAt: invitations.expiresAt,
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        workspaceLogo: workspaces.logo,
        workspaceMarkShape: workspaces.markShape,
        workspaceMarkPalette: workspaces.markPalette,
        inviterName: users.name,
      })
      .from(invitations)
      .innerJoin(workspaces, eq(workspaces.id, invitations.organizationId))
      .innerJoin(users, eq(users.id, invitations.inviterId))
      .where(
        and(
          sql`lower(${invitations.email}) = ${c.var.user.email.toLowerCase()}`,
          eq(invitations.status, "pending"),
          gt(invitations.expiresAt, new Date())
        )
      )

    return c.json({ invitations: mapUserInvitations(rows) })
  })

  .get("/owned-workspaces", async (c) => {
    const db = getDb()
    const owned = await ownedMemberships(db, c.var.user.id)
    if (owned.length === 0) return c.json({ workspaces: [] })

    const ids = owned.map((row) => row.organizationId)
    const [workspaceRows, memberRows] = await Promise.all([
      db
        .select({
          id: workspaces.id,
          name: workspaces.name,
          logo: workspaces.logo,
          markShape: workspaces.markShape,
          markPalette: workspaces.markPalette,
        })
        .from(workspaces)
        .where(inArray(workspaces.id, ids)),
      db
        .select({
          id: members.id,
          organizationId: members.organizationId,
          userId: members.userId,
          name: users.name,
          email: users.email,
          image: users.image,
        })
        .from(members)
        .innerJoin(users, eq(users.id, members.userId))
        .where(inArray(members.organizationId, ids))
        .orderBy(asc(members.createdAt)),
    ])

    const summaries = owned.flatMap((membership) => {
      const workspace = workspaceRows.find(
        (row) => row.id === membership.organizationId
      )
      if (!workspace) return []

      const inWorkspace = memberRows.filter(
        (row) => row.organizationId === workspace.id
      )
      return [
        {
          id: workspace.id,
          name: workspace.name,
          logo: workspace.logo,
          mark: markOf(workspace),
          memberCount: inWorkspace.length,
          candidates: inWorkspace
            .filter((row) => row.userId !== c.var.user.id)
            .map((row) => ({
              memberId: row.id,
              name: row.name,
              email: row.email,
              image: row.image,
            })),
        },
      ]
    })

    return c.json({ workspaces: summaries })
  })

  .delete("/", jsonBody(deleteAccountBody), async (c) => {
    const userId = c.var.user.id
    const actor = actorOf(c)
    const { plan, ...proofFields } = c.req.valid("json")
    const db = getDb()

    // Validate the whole plan before spending the code.
    const owned = await ownedMemberships(db, userId)
    assertPlanCovers(
      plan.map((item) => item.workspaceId),
      owned.map((row) => row.organizationId)
    )

    const transferTargets = plan.flatMap((item) =>
      item.action === "transfer" ? [item.memberId] : []
    )
    const targets =
      transferTargets.length === 0
        ? []
        : await db
            .select({
              id: members.id,
              organizationId: members.organizationId,
              userId: members.userId,
            })
            .from(members)
            .where(inArray(members.id, transferTargets))

    for (const item of plan) {
      if (item.action !== "transfer") continue
      const target = targets.find((row) => row.id === item.memberId)
      if (
        !target ||
        target.organizationId !== item.workspaceId ||
        target.userId === userId
      ) {
        throw new ApiError(
          400,
          "INVALID_TRANSFER_TARGET",
          "Pick another member of the same workspace"
        )
      }
    }

    await consumeConfirmation({
      userId,
      action: "delete-account",
      proof: proofOf(proofFields),
    })

    // Who hears of it, read before the rows are gone: the workspaces I was
    // in, the people of the ones that are deleted, and every inbox that had
    // one of their invitations (or one of mine, which go with the account).
    const deleted = plan.flatMap((item) =>
      item.action === "delete" ? [item.workspaceId] : []
    )
    const [joined, deletedPeople, deletedInvitees, sentInvitees] =
      await Promise.all([
        workspaceIdsOf(userId),
        Promise.all(deleted.map((id) => memberUserIds(id))),
        Promise.all(
          deleted.map((id) => pendingInviteeIds({ workspaceId: id }))
        ),
        pendingInviteeIds({ inviterId: userId }),
      ])

    await db.transaction(async (tx) => {
      // Re-read under lock: a transfer to this user while the request ran
      // would otherwise be deleted along with the account.
      const locked = await ownedMemberships(tx, userId, { lock: true })
      assertPlanCovers(
        plan.map((item) => item.workspaceId),
        locked.map((row) => row.organizationId)
      )

      // A transaction runs one statement at a time, so these cannot be
      // parallel anyway.
      for (const item of plan) {
        if (item.action === "transfer") {
          // oxlint-disable-next-line eslint/no-await-in-loop -- sequential inside one transaction
          await transferOwnership(tx, {
            organizationId: item.workspaceId,
            currentUserId: userId,
            actor,
            targetMemberId: item.memberId,
            after: { type: "leave" },
          })
        } else {
          // oxlint-disable-next-line eslint/no-await-in-loop -- sequential inside one transaction
          await deleteWorkspace(tx, item.workspaceId)
        }
      }

      // What is left are memberships in workspaces that outlive the account (the
      // owned ones were transferred or deleted above); the cascade below
      // would drop them without a trace.
      const remaining = await tx
        .select({
          id: members.id,
          organizationId: members.organizationId,
          role: members.role,
          createdAt: members.createdAt,
        })
        .from(members)
        .where(eq(members.userId, userId))
      const access = await loadMembershipsAccess(
        tx,
        remaining.map((membership) => membership.id)
      )
      for (const membership of remaining) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- sequential inside one transaction
        await recordAudit(tx, {
          organizationId: membership.organizationId,
          actor,
          action: "member.leave",
          details: {
            accessPreset: presetOf(
              access.get(membership.id) ?? ACCESS_PRESETS.basic
            ),
          },
          snapshot: { before: snapshotOf({ ...membership, userId }) },
        })
      }

      await purgeUser(tx, userId)
    })

    // Rows are gone (the plan was validated and applied in full): their
    // stored photo and the deleted workspaces' logos go too, transferred ones stay.
    await deleteOwnedImages({
      userId,
      workspaceIds: plan.flatMap((item) =>
        item.action === "delete" ? [item.workspaceId] : []
      ),
    })

    // The deleted workspaces end for everyone in them. The ones that stay
    // lose a member (and the invitations this person sent); whoever received
    // a workspace sees it among the ones they own.
    for (const workspaceId of deleted) void publishRevoke({ workspaceId })
    for (const workspaceId of joined) {
      if (deleted.includes(workspaceId)) continue
      void publishChange({
        workspaceId,
        topics: ["members", "invitations", "audit"],
      })
    }
    void publishUserChange({
      userIds: deletedPeople.flat(),
      topics: ["workspaces", "session"],
    })
    void publishUserChange({
      userIds: targets.map((row) => row.userId),
      topics: ["workspaces"],
    })
    void publishUserChange({
      userIds: [...deletedInvitees.flat(), ...sentInvitees],
      topics: ["invitations"],
    })
    // This person's own tabs and devices: the account is gone.
    void publishRevokeUser({ userId })

    // The session row is gone; this only clears the cookie in the browser.
    const signedOut = await auth.api
      .signOut({ headers: c.req.raw.headers, returnHeaders: true })
      .catch(() => null)
    for (const cookie of signedOut?.headers.getSetCookie() ?? []) {
      c.header("Set-Cookie", cookie, { append: true })
    }

    return c.json({ ok: true })
  })

/** The plan must name every owned workspace exactly once, and nothing else. */
function assertPlanCovers(planned: string[], owned: string[]) {
  const unique = new Set(planned)
  const complete =
    unique.size === planned.length &&
    unique.size === owned.length &&
    owned.every((id) => unique.has(id))

  if (!complete) {
    throw new ApiError(
      400,
      "PLAN_INCOMPLETE",
      "The plan must cover every workspace you own"
    )
  }
}
