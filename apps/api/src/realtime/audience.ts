import { and, eq, gt, sql } from "drizzle-orm"

import { getDb } from "../db"
import { invitations, members, users } from "../db/schema"
import { anyOf, type Executor } from "../workspaces/db"

/**
 * Who a change reaches beyond the workspace room: people whose own lists
 * (their workspaces, their inbox) show it. Read before the write that removes
 * the rows (a deleted workspace, a deleted account) or after the one that adds
 * them. Best-effort like every publish: a failed read only means fewer
 * people hear it live (their next fetch or reconnect still catches up), it
 * never fails the mutation.
 */
async function safely(read: () => Promise<string[]>): Promise<string[]> {
  try {
    return await read()
  } catch (error) {
    console.error(
      "[realtime] audience lookup failed:",
      error instanceof Error ? error.name : "unknown"
    )
    return []
  }
}

/** Everyone who belongs to the workspace. */
export function memberUserIds(
  workspaceId: string,
  executor: Executor = getDb()
) {
  return safely(async () => {
    const rows = await executor
      .select({ userId: members.userId })
      .from(members)
      .where(eq(members.organizationId, workspaceId))
    return rows.map((row) => row.userId)
  })
}

/** Every workspace the person belongs to. */
export function workspaceIdsOf(userId: string, executor: Executor = getDb()) {
  return safely(async () => {
    const rows = await executor
      .select({ workspaceId: members.organizationId })
      .from(members)
      .where(eq(members.userId, userId))
    return rows.map((row) => row.workspaceId)
  })
}

/**
 * Accounts that own one of these addresses. Account emails are stored
 * lowercase (better-auth lowercases them), so the addresses are lowercased
 * here and compared as they are: the unique index on `users.email` serves it.
 */
export function userIdsByEmails(
  emails: readonly string[],
  executor: Executor = getDb()
) {
  return safely(async () => {
    if (emails.length === 0) return []
    const rows = await executor
      .select({ id: users.id })
      .from(users)
      .where(
        anyOf(
          users.email,
          emails.map((email) => email.toLowerCase())
        )
      )
    return rows.map((row) => row.id)
  })
}

/**
 * Accounts with a pending invitation from the workspace, or sent by the
 * person: the ones whose inbox that invitation is in.
 */
export function pendingInviteeIds(
  scope: { workspaceId: string } | { inviterId: string },
  executor: Executor = getDb()
) {
  return safely(async () => {
    // One query: the invitation's address is matched to the account by the
    // unique index on `users.email` (invitation addresses are stored lowercase).
    const rows = await executor
      .select({ id: users.id })
      .from(invitations)
      .innerJoin(users, eq(users.email, sql`lower(${invitations.email})`))
      .where(
        and(
          "workspaceId" in scope
            ? eq(invitations.organizationId, scope.workspaceId)
            : eq(invitations.inviterId, scope.inviterId),
          eq(invitations.status, "pending"),
          gt(invitations.expiresAt, new Date())
        )
      )
    return [...new Set(rows.map((row) => row.id))]
  })
}
