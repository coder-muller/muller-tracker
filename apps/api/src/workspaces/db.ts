import { and, asc, eq, sql, type SQLWrapper } from "drizzle-orm"

import { getDb } from "../db"
import { members, sessions } from "../db/schema"
import { OWNER_ROLE_LABEL } from "./shared"

type Db = ReturnType<typeof getDb>
/** Either the pool or a transaction: both expose the same query builders. */
export type Executor = Db | Parameters<Parameters<Db["transaction"]>[0]>[0]

/**
 * `column in (...)` with ONE array parameter. `inArray` writes one placeholder
 * per value, so every list length is a different statement text and, with
 * server-side prepared statements, a separate prepared statement per
 * connection. An empty list matches nothing (`= any('{}')` is false).
 */
export function anyOf(column: SQLWrapper, values: readonly string[]) {
  return sql`${column} = any(${sql.param([...values])}::text[])`
}

export async function isMember(
  executor: Executor,
  organizationId: string,
  userId: string
) {
  const [row] = await executor
    .select({ id: members.id })
    .from(members)
    .where(
      and(
        eq(members.organizationId, organizationId),
        eq(members.userId, userId)
      )
    )
    .limit(1)
  return row !== undefined
}

/** The workspace a user lands in when none is active: their oldest membership. */
export async function findOldestWorkspaceId(
  executor: Executor,
  userId: string
): Promise<string | null> {
  const [row] = await executor
    .select({ organizationId: members.organizationId })
    .from(members)
    .where(eq(members.userId, userId))
    .orderBy(asc(members.createdAt))
    .limit(1)
  return row?.organizationId ?? null
}

/**
 * Sessions that still point at a workspace the user left (or that no longer
 * exists) fall back to the user's oldest remaining membership, or to none.
 * Without it the next request would carry a dangling active workspace.
 */
export async function repairActiveWorkspace(
  executor: Executor,
  organizationId: string,
  userId?: string
) {
  const oldestMembership = sql`(
    select ${members.organizationId} from ${members}
    where ${members.userId} = ${sessions.userId}
    order by ${members.createdAt} asc
    limit 1
  )`

  await executor
    .update(sessions)
    .set({ activeOrganizationId: oldestMembership })
    .where(
      and(
        eq(sessions.activeOrganizationId, organizationId),
        userId ? eq(sessions.userId, userId) : undefined
      )
    )
}

/** What the workspace calls its owner position ("Dono" until it renames it). */
export function ownerLabelOf(label: string | null | undefined) {
  return label?.trim() || OWNER_ROLE_LABEL
}
