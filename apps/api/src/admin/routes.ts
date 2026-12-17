import { and, count, desc, eq, gt, ilike, inArray, ne, sql } from "drizzle-orm"
import { createMiddleware } from "hono/factory"
import { Hono } from "hono"
import { z } from "zod"

import { consumeConfirmation } from "../account/passkey-store"
import { proofOf, withProof } from "../account/passkey-confirmation"
import { ownedMemberships, purgeUser } from "../account/user-removal"
import { recordAudit, snapshotOf } from "../audit/record"
import { getDb } from "../db"
import { adminAuditLog, members, sessions, users } from "../db/schema"
import { ApiError } from "../http/errors"
import { deleteOwnedImages } from "../images/cleanup"
import { requireSession, type SessionEnv } from "../http/session"
import { jsonBody, queryParams } from "../http/validate"
import { pendingInviteeIds } from "../realtime/audience"
import {
  changeNotification,
  publishAll,
  publishRevokeUser,
  userChangeNotifications,
} from "../realtime/publish"
import {
  isAtCapacity,
  isUserAtCapacity,
  subscribeAdmin,
} from "../realtime/rooms"
import { sseFrame, sseResponse } from "../realtime/sse"
import type { Executor } from "../workspaces/db"
import { loadOneMemberAccess } from "../workspaces/member-access"
import { accessSnapshot } from "../workspaces/member-audit"
import { deleteWorkspace } from "../workspaces/ownership"
import { hasOwnerRole } from "../workspaces/permissions"
import { presetOf } from "../workspaces/shared"
import { loadActivity } from "./activity"
import {
  ACTIVITY_METRICS,
  ACTIVITY_RANGES,
  canonicalTimeZone,
  DEFAULT_ACTIVITY_METRIC,
} from "./activity-range"
import {
  ADMIN_PAGE_SIZE,
  ADMIN_ROLE,
  BAN_DURATION_KEYS,
  BAN_DURATIONS,
  BAN_REASON_MAX_LENGTH,
  isBanActive,
  maskEmail,
  type AdminAction,
  type AdminAuditDetails,
} from "./shared"

/** Makes `\`, `%` and `_` literal inside a LIKE pattern. */
function escapeLike(term: string) {
  return term.replace(/[\\%_]/g, "\\$&")
}

const MAX_QUERY_LENGTH = 120
const MAX_OFFSET = 10_000

/**
 * Admins only. A signed-in non-admin gets 404, never 403, so probing
 * /api/admin tells nothing; without a session it is the usual 401 of every
 * custom route.
 */
const requireAdmin = createMiddleware<SessionEnv>(async (c, next) => {
  if (c.var.user.role !== ADMIN_ROLE) {
    throw new ApiError(404, "NOT_FOUND", "Not found")
  }
  await next()
})

const listQuery = z.object({
  q: z.string().trim().max(MAX_QUERY_LENGTH).optional(),
  offset: z.coerce.number().int().min(0).max(MAX_OFFSET).optional(),
})

const userParam = z.string().min(1).max(100)

const activityQuery = z.object({
  range: z.enum(ACTIVITY_RANGES),
  metric: z.enum(ACTIVITY_METRICS).default(DEFAULT_ACTIVITY_METRIC),
  tz: z
    .string()
    .max(64)
    .transform((value, ctx) => {
      const canonical = canonicalTimeZone(value)
      if (!canonical) {
        ctx.addIssue({ code: "custom", message: "Unknown time zone" })
        return z.NEVER
      }
      return canonical
    }),
})

/**
 * The stream says "something happened" at most this often: a busy minute
 * on the platform costs each admin tab one refetch per window, not one per
 * change.
 */
const ACTIVITY_FRAME_MS = 2_000

const banBody = withProof({
  reason: z.string().trim().min(1).max(BAN_REASON_MAX_LENGTH),
  duration: z.enum(BAN_DURATION_KEYS),
})

const revokeBody = withProof({})

const removeBody = withProof({
  confirmName: z.string().max(200),
})

/**
 * Who the search finds: by the exact address when it looks like one (so
 * nobody can enumerate addresses letter by letter), else by part of the name.
 */
function searchCondition(q: string | undefined) {
  if (!q) return undefined
  if (q.includes("@")) return sql`lower(${users.email}) = ${q.toLowerCase()}`
  return ilike(users.name, `%${escapeLike(q)}%`)
}

type Target = {
  id: string
  name: string
  email: string
  role: string | null
}

/** The account an action is about; never an admin (which includes oneself). */
async function loadTarget(executor: Executor, userId: string) {
  const [target] = await executor
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!target) throw new ApiError(404, "USER_NOT_FOUND", "No such user")
  if (target.role === ADMIN_ROLE) {
    throw new ApiError(
      403,
      "CANNOT_ACT_ON_ADMIN",
      "Admins cannot act on other admins or themselves"
    )
  }
  return target
}

async function recordAdminAudit(
  executor: Executor,
  input: {
    actor: { id: string; name: string }
    action: AdminAction
    target: Target
    details?: AdminAuditDetails
  }
) {
  await executor.insert(adminAuditLog).values({
    id: crypto.randomUUID(),
    actorId: input.actor.id,
    actorName: input.actor.name,
    action: input.action,
    targetId: input.target.id,
    // Name and masked address: enough to recognise the entry later, without
    // the log becoming a copy of everyone's e-mail.
    targetLabel: `${input.target.name} (${maskEmail(input.target.email)})`,
    details: input.details ?? {},
    createdAt: new Date(),
  })
}

/** Deletes every session and says how many were still open. */
async function endSessions(tx: Executor, userId: string) {
  const ended = await tx
    .delete(sessions)
    .where(eq(sessions.userId, userId))
    .returning({ expiresAt: sessions.expiresAt })
  const now = Date.now()
  return ended.filter((row) => row.expiresAt.getTime() > now).length
}

export const adminRoutes = new Hono<SessionEnv>()
  .use(requireSession)
  .use(requireAdmin)

  /**
   * The accounts, newest first, with the least that tells them apart: name,
   * masked address, when they joined, and what an admin can act on (ban,
   * open sessions, whether removing them would orphan a shared workspace).
   */
  .get("/users", queryParams(listQuery), async (c) => {
    const { q, offset = 0 } = c.req.valid("query")
    const db = getDb()
    const where = searchCondition(q)

    const [rows, [total]] = await Promise.all([
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          banned: users.banned,
          banReason: users.banReason,
          banExpires: users.banExpires,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(where)
        .orderBy(desc(users.createdAt), desc(users.id))
        .limit(ADMIN_PAGE_SIZE + 1)
        .offset(offset),
      db.select({ value: count() }).from(users).where(where),
    ])

    const page = rows.slice(0, ADMIN_PAGE_SIZE)
    const ids = page.map((row) => row.id)

    const [sessionCounts, ownerships] =
      ids.length === 0
        ? [[], []]
        : await Promise.all([
            db
              .select({ userId: sessions.userId, value: count() })
              .from(sessions)
              .where(
                and(
                  inArray(sessions.userId, ids),
                  gt(sessions.expiresAt, new Date())
                )
              )
              .groupBy(sessions.userId),
            // Memberships of listed people in workspaces that have someone else.
            db
              .select({ userId: members.userId, role: members.role })
              .from(members)
              .where(
                and(
                  inArray(members.userId, ids),
                  sql`exists (select 1 from ${members} as other where other.organization_id = ${members.organizationId} and other.user_id <> ${members.userId})`
                )
              ),
          ])

    const openSessions = new Map(
      sessionCounts.map((row) => [row.userId, row.value])
    )
    const sharedOwners = new Set(
      ownerships
        .filter((row) => hasOwnerRole(row.role))
        .map((row) => row.userId)
    )

    const now = Date.now()
    return c.json({
      users: page.map((row) => {
        const banned = isBanActive(row.banned, row.banExpires, now)
        return {
          id: row.id,
          name: row.name,
          email: maskEmail(row.email),
          createdAt: row.createdAt.toISOString(),
          isAdmin: row.role === ADMIN_ROLE,
          isMe: row.id === c.var.user.id,
          ban: banned
            ? {
                reason: row.banReason,
                expiresAt: row.banExpires?.toISOString() ?? null,
              }
            : null,
          sessions: openSessions.get(row.id) ?? 0,
          ownsSharedWorkspace: sharedOwners.has(row.id),
        }
      }),
      total: total?.value ?? 0,
      nextOffset:
        rows.length > ADMIN_PAGE_SIZE ? offset + ADMIN_PAGE_SIZE : null,
    })
  })

  /**
   * How much the platform did over a period, in the admin's time zone: the
   * chosen metric per bucket and the period before, and every metric's total.
   * Never a workspace, a person or what was done.
   */
  .get("/activity", queryParams(activityQuery), async (c) => {
    const { range, metric, tz } = c.req.valid("query")
    const report = await loadActivity(range, metric, tz)
    return c.json(report, 200, { "Cache-Control": "no-store" })
  })

  /**
   * `activity` frames (no data but the time) whenever anything counted
   * happens (a workspace changes, an account or a sign-in appears),
   * throttled to one per 2 s with the last one never dropped; `resync` when
   * signals may have been missed. Same heartbeat, max age and limits as the
   * workspaces' stream.
   */
  .get("/activity/stream", (c) => {
    const userId = c.var.user.id
    if (isAtCapacity() || isUserAtCapacity(userId)) {
      return c.json(
        { code: "REALTIME_FULL", message: "Too many open streams" },
        503,
        { "Retry-After": "30" }
      )
    }

    return sseResponse(c, ({ send }) => {
      let lastSent = 0
      let pending: ReturnType<typeof setTimeout> | null = null
      const flush = () => {
        pending = null
        lastSent = Date.now()
        send(sseFrame("activity", { at: lastSent }))
      }
      const release = subscribeAdmin(userId, (event) => {
        if (event.type === "resync") {
          send(sseFrame("resync", { at: Date.now() }))
          return
        }
        if (pending) return
        const wait = lastSent + ACTIVITY_FRAME_MS - Date.now()
        if (wait <= 0) flush()
        else pending = setTimeout(flush, wait)
      })
      if (!release) return null
      return () => {
        if (pending) clearTimeout(pending)
        release()
      }
    })
  })

  /** Suspends the account: every session ends now and no new one starts. */
  .post("/users/:id/ban", jsonBody(banBody), async (c) => {
    const userId = userParam.parse(c.req.param("id"))
    const { reason, duration, ...proofFields } = c.req.valid("json")
    const db = getDb()
    const actor = { id: c.var.user.id, name: c.var.user.name }

    // Checked before spending the proof, and again under lock below.
    await loadTarget(db, userId)
    await consumeConfirmation({
      userId: actor.id,
      action: "ban-user",
      proof: proofOf(proofFields),
    })

    const seconds = BAN_DURATIONS[duration]
    const banExpires =
      seconds === null ? null : new Date(Date.now() + seconds * 1000)

    await db.transaction(async (tx) => {
      const target = await loadTarget(tx, userId)
      await tx
        .update(users)
        .set({ banned: true, banReason: reason, banExpires })
        .where(eq(users.id, userId))
      const ended = await endSessions(tx, userId)
      await recordAdminAudit(tx, {
        actor,
        action: "user.ban",
        target,
        details: {
          reason,
          ...(banExpires ? { expiresAt: banExpires.toISOString() } : {}),
          sessions: ended,
        },
      })
    })

    // Their open streams end: their tabs reconnect, find no session and land
    // on sign-in. Best-effort, like every publish.
    void publishRevokeUser({ userId })
    return c.json({ ok: true })
  })

  /** Lifts a ban. Gives access back rather than taking it, so no step-up. */
  .post("/users/:id/unban", async (c) => {
    const userId = userParam.parse(c.req.param("id"))
    const actor = { id: c.var.user.id, name: c.var.user.name }

    await getDb().transaction(async (tx) => {
      const target = await loadTarget(tx, userId)
      const lifted = await tx
        .update(users)
        .set({ banned: false, banReason: null, banExpires: null })
        .where(and(eq(users.id, userId), eq(users.banned, true)))
        .returning({ id: users.id })
      // A second click, or a ban better-auth already lifted, logs nothing.
      if (lifted.length > 0) {
        await recordAdminAudit(tx, { actor, action: "user.unban", target })
      }
    })

    return c.json({ ok: true })
  })

  /**
   * Signs the person out everywhere, for "someone got into my account". They
   * can sign back in right away; it is not a ban.
   */
  .post("/users/:id/revoke-sessions", jsonBody(revokeBody), async (c) => {
    const userId = userParam.parse(c.req.param("id"))
    const db = getDb()
    const actor = { id: c.var.user.id, name: c.var.user.name }

    await loadTarget(db, userId)
    await consumeConfirmation({
      userId: actor.id,
      action: "revoke-user-sessions",
      proof: proofOf(c.req.valid("json")),
    })

    const ended = await db.transaction(async (tx) => {
      const target = await loadTarget(tx, userId)
      const sessionsEnded = await endSessions(tx, userId)
      await recordAdminAudit(tx, {
        actor,
        action: "user.sessions_revoke",
        target,
        details: { sessions: sessionsEnded },
      })
      return sessionsEnded
    })

    void publishRevokeUser({ userId })
    return c.json({ ended })
  })

  /**
   * Deletes the account. Refused while they own a workspace someone else is in:
   * that workspace and its people's data are not the admin's to delete. Workspaces
   * where they are alone go with them.
   */
  .delete("/users/:id", jsonBody(removeBody), async (c) => {
    const userId = userParam.parse(c.req.param("id"))
    const { confirmName, ...proofFields } = c.req.valid("json")
    const db = getDb()
    const actor = { id: c.var.user.id, name: c.var.user.name }

    const target = await loadTarget(db, userId)
    if (confirmName.trim() !== target.name.trim()) {
      throw new ApiError(400, "NAME_MISMATCH", "The name does not match")
    }
    await assertNoSharedWorkspace(db, userId)
    await consumeConfirmation({
      userId: actor.id,
      action: "remove-user",
      proof: proofOf(proofFields),
    })

    // Who hears of it, read before the rows are gone: every inbox that had
    // one of their invitations (or one to a workspace that goes with them).
    const [sentInvitees, aloneIds] = await Promise.all([
      pendingInviteeIds({ inviterId: userId }),
      ownedMemberships(db, userId),
    ])
    const aloneInvitees = (
      await Promise.all(
        aloneIds.map((row) =>
          pendingInviteeIds({ workspaceId: row.organizationId })
        )
      )
    ).flat()

    const { kept: keptWorkspaces, deleted: deletedWorkspaces } =
      await db.transaction(async (tx) => {
        const locked = await loadTarget(tx, userId)
        // Lock every membership of the person, not only the owned ones: a
        // transfer to them locks their member row, so the two serialize and
        // the owner check below sees a transfer that committed meanwhile
        // instead of deleting a workspace's new owner along with the account.
        await tx
          .select({ id: members.id })
          .from(members)
          .where(eq(members.userId, userId))
          .for("update")
        const owned = await ownedMemberships(tx, userId, { lock: true })
        await assertNoSharedWorkspace(tx, userId)
        const ownedIds = new Set(owned.map((row) => row.organizationId))
        for (const membership of owned) {
          // oxlint-disable-next-line eslint/no-await-in-loop -- sequential inside one transaction
          await deleteWorkspace(tx, membership.organizationId)
        }

        // The workspaces that outlive the account say who left them; the platform
        // admin stays out of their log (no actor), like a system action.
        // Same entry as a member removed by the workspace, access and snapshot
        // included, so the workspace can invite them again with that access.
        const remaining = await tx
          .select({
            id: members.id,
            organizationId: members.organizationId,
            role: members.role,
            createdAt: members.createdAt,
          })
          .from(members)
          .where(eq(members.userId, userId))
        const kept = remaining.filter(
          (row) => !ownedIds.has(row.organizationId)
        )
        for (const membership of kept) {
          // oxlint-disable-next-line eslint/no-await-in-loop -- sequential inside one transaction
          const access = await loadOneMemberAccess(
            tx,
            membership.organizationId,
            membership.id
          )
          // oxlint-disable-next-line eslint/no-await-in-loop -- sequential inside one transaction
          await recordAudit(tx, {
            organizationId: membership.organizationId,
            actor: null,
            action: "member.remove",
            target: { id: locked.id, label: locked.name },
            details: { accessPreset: presetOf(access) },
            snapshot: {
              before: snapshotOf({
                id: membership.id,
                userId: locked.id,
                role: membership.role,
                createdAt: membership.createdAt,
                user: { name: locked.name, email: locked.email },
                access: accessSnapshot(access),
              }),
            },
          })
        }

        const ended = await endSessions(tx, userId)
        await recordAdminAudit(tx, {
          actor,
          action: "user.remove",
          target: locked,
          details: { sessions: ended },
        })
        await purgeUser(tx, userId)
        return {
          kept: kept.map((row) => row.organizationId),
          deleted: [...ownedIds],
        }
      })

    // After commit: their photo and the deleted workspaces' logos.
    await deleteOwnedImages({ userId, workspaceIds: deletedWorkspaces })

    // The workspaces that stay lose a member and the invitations they sent;
    // the person's own streams end with the account.
    void publishAll([
      ...keptWorkspaces.map((workspaceId) =>
        changeNotification({
          workspaceId,
          topics: ["members", "invitations", "audit"],
        })
      ),
      ...userChangeNotifications({
        userIds: [...sentInvitees, ...aloneInvitees],
        topics: ["invitations"],
      }),
    ])
    void publishRevokeUser({ userId })
    return c.json({ ok: true })
  })

/** 409 when the person owns a workspace that has anyone else in it. */
async function assertNoSharedWorkspace(executor: Executor, userId: string) {
  const owned = await ownedMemberships(executor, userId)
  if (owned.length === 0) return
  const [shared] = await executor
    .select({ value: count() })
    .from(members)
    .where(
      and(
        inArray(
          members.organizationId,
          owned.map((row) => row.organizationId)
        ),
        ne(members.userId, userId)
      )
    )
  if ((shared?.value ?? 0) > 0) {
    throw new ApiError(
      409,
      "OWNS_SHARED_WORKSPACE",
      "This person owns a workspace with other members"
    )
  }
}
