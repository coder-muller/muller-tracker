import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm"

import { auditLog, auditSnapshot, projects, users } from "../db/schema"
import { ApiError } from "../http/errors"
import type { Executor } from "../workspaces/db"
import type { ProjectScope } from "../workspaces/project-scope"
import {
  actionsAtLeast,
  actionsIn,
  AUDIT_PAGE_MAX,
  AUDIT_PAGE_SIZE,
  domainOf,
  riskOf,
  type AuditAgent,
  type AuditDomain,
  type AuditPage,
  type AuditRisk,
  type AuditSnapshot,
} from "./shared"

export type AuditFilters = {
  /** The lowest risk to list. */
  risk?: AuditRisk
  domain?: AuditDomain
  actorId?: string
  /** An agent's key id. */
  agentId?: string
  cursor?: string
  limit?: number
}

/**
 * Leaves out what a reader limited to some projects may not see: who sees
 * which project (`member.projects`), a project's own entries (its id is the
 * target) and every task entry of a project they cannot see. A task entry
 * names its project in `details.projectId`; older entries only have the task
 * code in the note, whose project key is looked up, and an entry that names
 * neither is hidden when unsure.
 */
function auditScopeCondition(
  organizationId: string,
  scope: ProjectScope
): SQL | undefined {
  if (scope === null) return undefined
  const ids = sql.param([...scope])
  return sql`not (
    ${auditLog.action} = 'member.projects'
    or (${auditLog.action} like 'project.%'
      and coalesce(${auditLog.targetId}, '') <> all(${ids}::text[]))
    or (${auditLog.action} like 'task.%'
      and not (
        case when ${auditLog.details} ? 'projectId'
          then ${auditLog.details}->>'projectId' = any(${ids}::text[])
          else split_part(coalesce(${auditLog.details}->>'note', ''), '-', 1) in (
            select ${projects.key} from ${projects}
            where ${projects.organizationId} = ${organizationId}
              and ${projects.id} = any(${ids}::text[]))
        end))
  )`
}

type Cursor = { at: Date; id: string }

/** Opaque to clients: the position of the last entry of a page. */
export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(`${cursor.at.toISOString()}|${cursor.id}`).toString(
    "base64url"
  )
}

export function decodeCursor(value: string): Cursor {
  const invalid = new ApiError(400, "INVALID_CURSOR", "Invalid cursor")
  const [iso, id, ...rest] = Buffer.from(value, "base64url")
    .toString("utf8")
    .split("|")
  if (!iso || !id || rest.length > 0) throw invalid
  const at = new Date(iso)
  // Round-tripping rejects dates the parser only half understood.
  if (Number.isNaN(at.getTime()) || at.toISOString() !== iso) throw invalid
  return { at, id }
}

/** Newest first, `limit` entries at a time, with a cursor for the rest. */
export async function listAudit(
  executor: Executor,
  organizationId: string,
  scope: ProjectScope,
  filters: AuditFilters = {}
): Promise<AuditPage> {
  const limit = Math.min(
    Math.max(filters.limit ?? AUDIT_PAGE_SIZE, 1),
    AUDIT_PAGE_MAX
  )

  const conditions: (SQL | undefined)[] = [
    eq(auditLog.organizationId, organizationId),
    auditScopeCondition(organizationId, scope),
  ]
  // Every action is at least "low", so that filter would match everything.
  if (filters.risk && filters.risk !== "low") {
    conditions.push(inArray(auditLog.action, actionsAtLeast(filters.risk)))
  }
  if (filters.domain) {
    conditions.push(inArray(auditLog.action, actionsIn(filters.domain)))
  }
  if (filters.actorId) conditions.push(eq(auditLog.actorId, filters.actorId))
  if (filters.agentId) conditions.push(eq(auditLog.actorKeyId, filters.agentId))
  if (filters.cursor) {
    const { at, id } = decodeCursor(filters.cursor)
    conditions.push(
      or(
        lt(auditLog.createdAt, at),
        and(eq(auditLog.createdAt, at), lt(auditLog.id, id))
      )
    )
  }

  const rows = await executor
    .select({
      id: auditLog.id,
      action: auditLog.action,
      createdAt: auditLog.createdAt,
      actorId: auditLog.actorId,
      actorName: auditLog.actorName,
      actorKeyId: auditLog.actorKeyId,
      actorAvatar: auditLog.actorAvatar,
      targetId: auditLog.targetId,
      targetLabel: auditLog.targetLabel,
      details: auditLog.details,
      // A left join on the snapshot's primary key probes the index once per
      // page row. The `exists (select ...)` form was planned as a hashed
      // subplan that seq-scanned the whole snapshot table on every request.
      hasData: sql<boolean>`${auditSnapshot.auditId} is not null`,
      userName: users.name,
      userImage: users.image,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorId))
    .leftJoin(auditSnapshot, eq(auditSnapshot.auditId, auditLog.id))
    .where(and(...conditions))
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(limit + 1)

  const page = rows.slice(0, limit)
  const last = page.at(-1)

  return {
    entries: page.map((row) => {
      const name = row.userName ?? row.actorName
      return {
        id: row.id,
        action: row.action,
        domain: domainOf(row.action),
        risk: riskOf(row.action),
        at: row.createdAt.toISOString(),
        actor:
          name === null
            ? null
            : {
                id: row.actorId,
                name,
                image: row.userImage,
                ...(row.actorKeyId
                  ? {
                      agent: {
                        keyId: row.actorKeyId,
                        avatar: row.actorAvatar,
                      },
                    }
                  : {}),
              },
        target:
          row.targetId !== null && row.targetLabel !== null
            ? { id: row.targetId, label: row.targetLabel }
            : null,
        details: row.details,
        hasData: row.hasData,
      }
    }),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor({ at: last.createdAt, id: last.id })
        : null,
  }
}

/** How many agents the "who" filter lists. */
const AUDIT_AGENTS_MAX = 200

/** The agents that appear in the log, by their latest name and look. */
export async function listAuditAgents(
  executor: Executor,
  organizationId: string
): Promise<AuditAgent[]> {
  // Each key's latest entry, then the most recently active keys first.
  const latest = executor
    .selectDistinctOn([auditLog.actorKeyId], {
      keyId: auditLog.actorKeyId,
      name: auditLog.actorName,
      avatar: auditLog.actorAvatar,
      at: auditLog.createdAt,
    })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.organizationId, organizationId),
        isNotNull(auditLog.actorKeyId)
      )
    )
    .orderBy(auditLog.actorKeyId, desc(auditLog.createdAt), desc(auditLog.id))
    .as("latest")
  const rows = await executor
    .select()
    .from(latest)
    .orderBy(desc(latest.at))
    .limit(AUDIT_AGENTS_MAX)
  return rows.flatMap((row) =>
    row.keyId
      ? [{ keyId: row.keyId, name: row.name ?? "Agente", avatar: row.avatar }]
      : []
  )
}

/**
 * The data an entry kept. Null when the entry is not in this workspace; both
 * sides null when it has no snapshot.
 */
export async function getAuditSnapshot(
  executor: Executor,
  organizationId: string,
  scope: ProjectScope,
  entryId: string
): Promise<AuditSnapshot | null> {
  const [entry] = await executor
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.id, entryId),
        eq(auditLog.organizationId, organizationId),
        auditScopeCondition(organizationId, scope)
      )
    )
    .limit(1)
  if (!entry) return null

  const [row] = await executor
    .select({ before: auditSnapshot.before, after: auditSnapshot.after })
    .from(auditSnapshot)
    .where(eq(auditSnapshot.auditId, entryId))
    .limit(1)
  return { before: row?.before ?? null, after: row?.after ?? null }
}
