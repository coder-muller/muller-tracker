import { and, eq, gt, inArray } from "drizzle-orm"
import { isAPIError } from "better-auth/api"
import { Hono } from "hono"
import { z } from "zod"

import {
  actorOf,
  recordAudit,
  snapshotDelta,
  snapshotOf,
} from "../audit/record"
import { auth } from "../auth/server"
import { getDb } from "../db"
import { invitations, members, users } from "../db/schema"
import { ApiError } from "../http/errors"
import { jsonBody } from "../http/validate"
import { publishToAddresses } from "../realtime/announce"
import { publishFromRequest } from "../realtime/publish"
import { lockBucket, recordSends, refundSends, sendTimes } from "../send-events"
import { withInvitationPreset } from "../auth/invitation-preset"
import {
  requirePermission,
  type WorkspaceContext,
  type WorkspaceEnv,
} from "./context"
import {
  INVITE_EMAILS_PER_USER_WINDOW,
  INVITE_WINDOW_SECONDS,
  inviteLimitRetryAfter,
  isValidEmail,
  normalizeEmails,
  remainingInviteEmails,
  remainingUserInviteEmails,
  resendBlock,
  type InviteStatus,
} from "./invitations"
import { holdsFullAccess } from "./member-access"
import { findPendingInvitation } from "./queries"
import {
  ACCESS_PRESET_KEYS,
  presetOrBasic,
  MAX_INVITE_EMAILS,
  MEMBER_ROLE,
  type AccessPresetKey,
} from "./shared"

const inviteBody = z.object({
  emails: z.array(z.string().max(320)).min(1).max(MAX_INVITE_EMAILS),
  preset: z.enum(ACCESS_PRESET_KEYS),
})

/**
 * Inviting (or touching an invitation) with full access hands out every
 * permission, so only someone who holds all of it may.
 */
function assertCanGivePreset(
  workspace: WorkspaceContext,
  preset: AccessPresetKey
) {
  if (preset === "full" && !holdsFullAccess(workspace)) {
    throw new ApiError(
      403,
      "PERMISSION_NOT_GRANTABLE",
      "Only someone with full access can invite with full access"
    )
  }
}

type InviteResult = {
  email: string
  status: InviteStatus
  invitationId?: string
}

type InviteOutcome = InviteResult & { snapshot?: Record<string, unknown> }

/** What recreates an invitation: never its link or any token. */
function invitationSnapshot(row: {
  id: string
  email: string
  accessPreset?: string | null
  status?: string
  expiresAt: Date | string
  createdAt?: Date | string
  inviterId: string
}) {
  return snapshotOf({
    id: row.id,
    email: row.email,
    accessPreset: row.accessPreset,
    status: row.status,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    inviterId: row.inviterId,
  })
}

const workspaceBucket = (organizationId: string) =>
  `invite-workspace:${organizationId}`
const userBucket = (userId: string) => `invite-user:${userId}`
const invitationBucket = (invitationId: string) => `invite:${invitationId}`
const windowStart = (now: Date) =>
  new Date(now.getTime() - INVITE_WINDOW_SECONDS * 1000)

function limitError(
  blocked: {
    code: "COOLDOWN" | "INVITE_LIMIT"
    retryAfter: number
    scope?: "workspace" | "user"
  },
  extra: Record<string, unknown> = {}
) {
  return new ApiError(
    429,
    blocked.code,
    blocked.code === "COOLDOWN"
      ? "Wait before sending this invitation again"
      : blocked.scope === "user"
        ? "You reached your daily invitation email limit"
        : "This workspace reached its daily invitation email limit",
    { retryAfter: blocked.retryAfter, ...extra }
  )
}

export const invitationsRoutes = new Hono<WorkspaceEnv>()
  .post("/", jsonBody(inviteBody), async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { invitation: ["create"] })

    const { emails, preset } = c.req.valid("json")
    assertCanGivePreset(workspace, preset)

    const db = getDb()
    const userId = c.var.user.id

    const normalized = normalizeEmails(emails)
    const valid = normalized.filter(isValidEmail)

    // Two queries cover the whole batch: who is already in, who is pending.
    const [memberRows, pendingRows] =
      valid.length === 0
        ? [[], []]
        : await Promise.all([
            db
              .select({ email: users.email })
              .from(members)
              .innerJoin(users, eq(users.id, members.userId))
              .where(
                and(
                  eq(members.organizationId, workspace.organizationId),
                  inArray(users.email, valid)
                )
              ),
            db
              .select({ id: invitations.id, email: invitations.email })
              .from(invitations)
              .where(
                and(
                  eq(invitations.organizationId, workspace.organizationId),
                  eq(invitations.status, "pending"),
                  gt(invitations.expiresAt, new Date()),
                  inArray(invitations.email, valid)
                )
              ),
          ])

    const memberEmails = new Set(memberRows.map((row) => row.email))
    const pendingByEmail = new Map(
      pendingRows.map((row) => [row.email, row.id])
    )

    const toInvite = normalized.filter(
      (email) =>
        isValidEmail(email) &&
        !memberEmails.has(email) &&
        !pendingByEmail.has(email)
    )

    // Reserve the workspace's daily email budget up front (all or nothing), so
    // concurrent batches cannot jointly exceed it. Emails that never leave
    // give their slot back below.
    const now = new Date()
    // The sender's own daily budget (across all their workspaces) is reserved in
    // the same transaction. Locks are always taken workspace first, then user.
    const reserved = { workspace: [] as string[], user: [] as string[] }
    if (toInvite.length > 0) {
      await db.transaction(async (tx) => {
        await lockBucket(tx, workspaceBucket(workspace.organizationId))
        await lockBucket(tx, userBucket(userId))
        const [sent, userSent] = await Promise.all([
          sendTimes(
            tx,
            workspaceBucket(workspace.organizationId),
            windowStart(now)
          ),
          sendTimes(tx, userBucket(userId), windowStart(now)),
        ])
        const remaining = Math.min(
          remainingInviteEmails(sent, now),
          remainingUserInviteEmails(userSent, now)
        )
        const workspaceRetry = inviteLimitRetryAfter(sent, now, toInvite.length)
        if (workspaceRetry > 0) {
          throw limitError(
            {
              code: "INVITE_LIMIT",
              retryAfter: workspaceRetry,
              scope: "workspace",
            },
            { remaining }
          )
        }
        const userRetry = inviteLimitRetryAfter(
          userSent,
          now,
          toInvite.length,
          INVITE_EMAILS_PER_USER_WINDOW
        )
        if (userRetry > 0) {
          throw limitError(
            { code: "INVITE_LIMIT", retryAfter: userRetry, scope: "user" },
            { remaining }
          )
        }
        reserved.workspace = await recordSends(
          tx,
          workspaceBucket(workspace.organizationId),
          now,
          toInvite.length
        )
        reserved.user = await recordSends(
          tx,
          userBucket(userId),
          now,
          toInvite.length
        )
      })
    }
    const reservedByEmail = new Map(
      toInvite.map((email, index) => [
        email,
        [reserved.workspace[index], reserved.user[index]].filter(
          (id): id is string => id !== undefined
        ),
      ])
    )

    const results: InviteResult[] = []
    for (const email of normalized) {
      if (!isValidEmail(email)) {
        results.push({ email, status: "invalid" })
      } else if (memberEmails.has(email)) {
        results.push({ email, status: "already_member" })
      } else if (pendingByEmail.has(email)) {
        results.push({
          email,
          status: "already_invited",
          invitationId: pendingByEmail.get(email),
        })
      } else {
        // One at a time: each invite is a better-auth call that checks limits
        // and sends mail, and the batch is capped at 20.
        // oxlint-disable-next-line eslint/no-await-in-loop -- sequential on purpose
        const result = await invite(
          c.req.raw.headers,
          workspace.organizationId,
          email,
          preset
        )
        const { snapshot, ...publicResult } = result
        results.push(publicResult)

        const slot = reservedByEmail.get(email)
        if (result.status === "invited" && result.invitationId) {
          // oxlint-disable-next-line eslint/no-await-in-loop -- sequential on purpose
          await recordAudit(db, {
            organizationId: workspace.organizationId,
            actor: actorOf(c),
            action: "invitation.create",
            target: { id: result.invitationId, label: email },
            details: { accessPreset: preset },
            snapshot: { after: snapshot },
          })
          // Starts the invitation's own resend cooldown.
          // oxlint-disable-next-line eslint/no-await-in-loop -- sequential on purpose
          await recordSends(
            db,
            invitationBucket(result.invitationId),
            new Date()
          )
        } else if (slot) {
          // Nothing was sent for this address: its slots go back.
          // oxlint-disable-next-line eslint/no-await-in-loop -- sequential on purpose
          await refundSends(db, slot)
        }
      }
    }

    // The pending list for the workspace, and the inbox of each invitee who
    // already has an account.
    const invited = results.filter((result) => result.status === "invited")
    if (invited.length > 0) {
      void publishFromRequest(c, workspace.organizationId, [
        "invitations",
        "audit",
      ])
      void publishToAddresses(
        c,
        invited.map((result) => result.email),
        ["invitations"]
      )
    }
    return c.json({ results })
  })

  .post("/:id/resend", async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { invitation: ["create"] })

    const invitation = await findPendingInvitation(
      workspace.organizationId,
      c.req.param("id")
    )
    if (!invitation)
      throw new ApiError(404, "NOT_FOUND", "Invitation not found")

    assertCanGivePreset(workspace, presetOrBasic(invitation.accessPreset))

    // Cooldown and daily cap are judged and recorded under one lock, so two
    // clicks (or two admins) cannot both pass.
    const db = getDb()
    const now = new Date()
    const reserved = await db.transaction(async (tx) => {
      await lockBucket(tx, workspaceBucket(workspace.organizationId))
      await lockBucket(tx, userBucket(c.var.user.id))
      const [invitationSent, workspaceSent, userSent] = await Promise.all([
        sendTimes(tx, invitationBucket(invitation.id), windowStart(now)),
        sendTimes(
          tx,
          workspaceBucket(workspace.organizationId),
          windowStart(now)
        ),
        sendTimes(tx, userBucket(c.var.user.id), windowStart(now)),
      ])
      const blocked = resendBlock({
        now,
        invitationSentAt: invitationSent,
        workspaceSentAt: workspaceSent,
        userSentAt: userSent,
      })
      if (blocked) throw limitError(blocked)

      return [
        ...(await recordSends(
          tx,
          workspaceBucket(workspace.organizationId),
          now
        )),
        ...(await recordSends(tx, userBucket(c.var.user.id), now)),
        ...(await recordSends(tx, invitationBucket(invitation.id), now)),
      ]
    })

    // better-auth's own resend renews the expiry and sends the email again.
    const renewed = await auth.api
      .createInvitation({
        headers: c.req.raw.headers,
        body: {
          email: invitation.email,
          role: MEMBER_ROLE,
          organizationId: workspace.organizationId,
          resend: true,
        },
      })
      .catch(async (error: unknown) => {
        await refundSends(db, reserved)
        throw error
      })

    await recordAudit(db, {
      organizationId: workspace.organizationId,
      actor: actorOf(c),
      action: "invitation.resend",
      target: { id: renewed.id, label: invitation.email },
      // Only the renewed deadline changes.
      snapshot: snapshotDelta(
        { expiresAt: invitation.expiresAt },
        { expiresAt: renewed.expiresAt }
      ),
    })
    // The new deadline, in the workspace's list and in the invitee's inbox.
    void publishFromRequest(
      c,
      workspace.organizationId,
      ["invitations", "audit"],
      "workspace",
      [invitation.id]
    )
    void publishToAddresses(c, [invitation.email], ["invitations"])
    return c.json({ invitationId: renewed.id, expiresAt: renewed.expiresAt })
  })

  .delete("/:id", async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { invitation: ["cancel"] })

    // Expired invitations can still be cancelled: they just are not listed.
    const invitation = await findPendingInvitation(
      workspace.organizationId,
      c.req.param("id"),
      { includeExpired: true }
    )
    if (!invitation)
      throw new ApiError(404, "NOT_FOUND", "Invitation not found")

    const preset = presetOrBasic(invitation.accessPreset)
    assertCanGivePreset(workspace, preset)

    await auth.api.cancelInvitation({
      headers: c.req.raw.headers,
      body: { invitationId: invitation.id },
    })
    await recordAudit(getDb(), {
      organizationId: workspace.organizationId,
      actor: actorOf(c),
      action: "invitation.cancel",
      target: { id: invitation.id, label: invitation.email },
      details: { accessPreset: preset },
      snapshot: { before: invitationSnapshot(invitation) },
    })

    void publishFromRequest(
      c,
      workspace.organizationId,
      ["invitations", "audit"],
      "workspace",
      [invitation.id]
    )
    void publishToAddresses(c, [invitation.email], ["invitations"])
    return c.json({ ok: true })
  })

async function invite(
  headers: Headers,
  organizationId: string,
  email: string,
  preset: AccessPresetKey
): Promise<InviteOutcome> {
  try {
    // The preset reaches the `beforeCreateInvitation` hook through the async
    // context: browsers cannot set it (`input: false`), only this route can.
    const created = await withInvitationPreset(preset, () =>
      auth.api.createInvitation({
        headers,
        body: { email, role: MEMBER_ROLE, organizationId },
      })
    )
    return {
      email,
      status: "invited",
      invitationId: created.id,
      snapshot: invitationSnapshot({ ...created, accessPreset: preset }),
    }
  } catch (error) {
    // A race with another invite or join: the answer is still per email.
    const code = isAPIError(error)
      ? (error.body as { code?: string } | undefined)?.code
      : undefined
    if (code === "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION") {
      return { email, status: "already_member" }
    }
    if (code === "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION") {
      return { email, status: "already_invited" }
    }
    console.error("[workspaces] could not create invitation", error)
    return { email, status: "failed" }
  }
}
