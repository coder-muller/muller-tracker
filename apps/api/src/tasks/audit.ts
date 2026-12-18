import { and, eq } from "drizzle-orm"

import { auditActorOf, recordAudit } from "../audit/record"
import type { AuditAction, AuditChange, AuditDetails } from "../audit/shared"
import { projects, tasks } from "../db/schema"
import type { Executor } from "../workspaces/db"
import type { Actor } from "./actor"
import { taskCode, type TaskStatus } from "./shared"

type TaskAuditScope = { organizationId: string; taskId: string; actor: Actor }

/** "TRA-3 Title": how the log names a task (kept as text: the task may be deleted). */
function taskLabel(code: string, title: string) {
  return `${code} ${title}`.slice(0, 200)
}

/** A status change as the log keeps it (the codes; the web writes them in pt-BR). */
export function statusChange(from: TaskStatus, to: TaskStatus): AuditChange {
  return { field: "status", from, to }
}

/**
 * Appends the audit entry of a task action, in the transaction of the change
 * it describes. The task's code and title are read here, so a caller only
 * names what happened. Heartbeats and comments are not audited: the task's
 * history already holds them.
 */
export async function recordTaskAudit(
  tx: Executor,
  scope: TaskAuditScope,
  action: AuditAction,
  changes: AuditChange[] = [],
  extra: Pick<AuditDetails, "count" | "holder" | "merge"> = {}
) {
  const [row] = await tx
    .select({
      projectId: projects.id,
      key: projects.key,
      number: tasks.number,
      title: tasks.title,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(
      and(
        eq(tasks.id, scope.taskId),
        eq(tasks.organizationId, scope.organizationId)
      )
    )
  if (!row) {
    // The caller's transaction rolls back: no change goes unaudited.
    throw new Error(`Audit: task ${scope.taskId} not found`)
  }
  const code = taskCode(row.key, row.number)
  await recordAudit(tx, {
    organizationId: scope.organizationId,
    actor: auditActorOf(scope.actor),
    action,
    target: { id: scope.taskId, label: taskLabel(code, row.title) },
    details: {
      note: code,
      projectId: row.projectId,
      ...extra,
      ...(changes.length > 0 ? { changes } : {}),
    },
  })
}
