import { and, eq, isNull, sql } from "drizzle-orm"

import { getDb } from "../db"
import { projects, taskEvents, tasks } from "../db/schema"
import { ApiError } from "../http/errors"
import type { Executor } from "../workspaces/db"
import type { AuditChange } from "../audit/shared"
import { eventRow, type Actor, type NewEvent } from "./actor"
import { recordTaskAudit, statusChange } from "./audit"
import { newId } from "./ids"
import { iso, notFound } from "./queries"
import {
  LEASE_MS,
  normalizePrUrl,
  STATUS_LABEL,
  taskCode,
  type Priority,
  type TaskStatus,
  type WireTaskEvent,
} from "./shared"
import { canDo, canMove, whyNot, type DedicatedAction } from "./transitions"

const LEASE_SECONDS = LEASE_MS / 1000

/** `now() + 30 minutes`, from the one constant the agents are told about. */
const leaseEnd = sql`now() + ${LEASE_SECONDS}::int * interval '1 second'`

type Scope = { organizationId: string; taskId: string }

async function insertEvents(
  tx: Executor,
  scope: Scope & { actor: Actor },
  events: readonly NewEvent[]
) {
  if (events.length === 0) return []
  const at = new Date()
  const rows = events.map((event) => eventRow(scope, event, at))
  await tx.insert(taskEvents).values(rows)
  return rows
}

/** An inserted history row as the wire shape. */
function wireEvent(row: ReturnType<typeof eventRow>): WireTaskEvent {
  return {
    id: row.id,
    kind: row.kind,
    actorType: row.actorType,
    actorName: row.actorName,
    actorAvatar: row.actorAvatar,
    actorClient: row.actorClient,
    body: row.body,
    data: row.data,
    createdAt: row.createdAt.toISOString(),
  }
}

/** The task's row, locked for the rest of the transaction. */
async function lockTask(tx: Executor, scope: Scope) {
  const [row] = await tx
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      number: tasks.number,
      title: tasks.title,
      description: tasks.description,
      status: tasks.status,
      priority: tasks.priority,
      prUrl: tasks.prUrl,
      claimedByKeyId: tasks.claimedByKeyId,
      claimedByName: tasks.claimedByName,
      leaseExpiresAt: tasks.leaseExpiresAt,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.id, scope.taskId),
        eq(tasks.organizationId, scope.organizationId)
      )
    )
    .for("update")
  if (!row) return notFound()
  return row
}

/** What a status change clears: a claim only lives while a task is "doing". */
const NO_CLAIM = {
  claimedByKeyId: null,
  claimedByName: null,
  claimedByAvatar: null,
  claimedByClient: null,
  leaseExpiresAt: null,
} as const

function invalidStatus(message: string): never {
  throw new ApiError(409, "INVALID_STATUS", message)
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

export async function createTask(input: {
  organizationId: string
  projectId: string
  title: string
  description?: string | undefined
  priority?: Priority | undefined
  actor: Actor
}) {
  const id = newId()
  return getDb().transaction(async (tx) => {
    // The number comes from one atomic UPDATE ... RETURNING: two creations
    // can never read the same counter, and a rolled-back one gives it back.
    const [project] = await tx
      .update(projects)
      .set({ nextNumber: sql`${projects.nextNumber} + 1` })
      .where(
        and(
          eq(projects.id, input.projectId),
          eq(projects.organizationId, input.organizationId),
          isNull(projects.archivedAt)
        )
      )
      .returning({
        key: projects.key,
        number: sql<number>`${projects.nextNumber} - 1`,
      })
    if (!project) {
      throw new ApiError(
        404,
        "NOT_FOUND",
        "Project not found or archived: list the projects with list_projects"
      )
    }

    const { actor } = input
    await tx.insert(tasks).values({
      id,
      organizationId: input.organizationId,
      projectId: input.projectId,
      number: project.number,
      title: input.title,
      description: input.description ?? "",
      priority: input.priority ?? "none",
      createdByUserId: actor.type === "user" ? actor.userId : null,
      createdByName: actor.name,
      createdByKeyId: actor.type === "agent" ? actor.keyId : null,
      createdByAvatar: actor.type === "agent" ? actor.avatar : null,
    })
    await insertEvents(
      tx,
      { organizationId: input.organizationId, taskId: id, actor },
      [{ kind: "created" }]
    )
    await recordTaskAudit(
      tx,
      { organizationId: input.organizationId, taskId: id, actor },
      "task.create"
    )
    return {
      id,
      projectId: input.projectId,
      number: project.number,
      code: taskCode(project.key, project.number),
    }
  })
}

// ---------------------------------------------------------------------------
// People: edit, approve, return, complete
// ---------------------------------------------------------------------------

export type TaskPatch = {
  title?: string | undefined
  description?: string | undefined
  priority?: Priority | undefined
  status?: TaskStatus | undefined
  prUrl?: string | null | undefined
}

/** Applies a person's edit and writes what changed to the history. */
export async function updateTask(input: {
  organizationId: string
  taskId: string
  actor: Actor
  patch: TaskPatch
}) {
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  return getDb().transaction(async (tx) => {
    const current = await lockTask(tx, scope)
    const { patch } = input
    const set: Partial<typeof tasks.$inferInsert> = {}
    const events: NewEvent[] = []
    const fields: string[] = []
    const changes: AuditChange[] = []
    let moved: AuditChange | null = null

    if (patch.title !== undefined && patch.title !== current.title) {
      set.title = patch.title
      fields.push("title")
      changes.push({ field: "title", from: current.title, to: patch.title })
    }
    if (
      patch.description !== undefined &&
      patch.description !== current.description
    ) {
      set.description = patch.description
      fields.push("description")
      changes.push({ field: "description" })
    }
    if (patch.priority !== undefined && patch.priority !== current.priority) {
      set.priority = patch.priority
      fields.push("priority")
      changes.push({
        field: "priority",
        from: current.priority,
        to: patch.priority,
      })
    }
    if (fields.length > 0) events.push({ kind: "edited", data: { fields } })

    // A link is its own entry; clearing one is an edit.
    let linked: AuditChange | null = null
    if (patch.prUrl !== undefined && patch.prUrl !== current.prUrl) {
      set.prUrl = patch.prUrl
      const change: AuditChange = {
        field: "pr",
        from: current.prUrl,
        to: patch.prUrl,
      }
      if (patch.prUrl) linked = change
      else changes.push(change)
      events.push(
        patch.prUrl
          ? { kind: "pr_linked", data: { url: patch.prUrl } }
          : { kind: "edited", data: { fields: ["prUrl"] } }
      )
    }

    if (patch.status !== undefined && patch.status !== current.status) {
      if (!canMove(current.status, patch.status, "person")) {
        invalidStatus("That status change is not allowed")
      }
      Object.assign(set, {
        status: patch.status,
        statusChangedAt: new Date(),
        ...NO_CLAIM,
      })
      if (current.status === "doing" && current.claimedByName) {
        // Moved by hand while an agent held it: the agent's claim ends here.
        events.push({
          kind: "released",
          data: { previousHolder: current.claimedByName },
        })
      }
      events.push({
        kind: "status",
        data: { from: current.status, to: patch.status },
      })
      moved = statusChange(current.status, patch.status)
    }

    if (events.length === 0) return { taskId: input.taskId, changed: false }

    set.updatedAt = new Date()
    await tx.update(tasks).set(set).where(eq(tasks.id, input.taskId))
    await insertEvents(tx, { ...scope, actor: input.actor }, events)
    const audited = { ...scope, actor: input.actor }
    if (changes.length > 0) {
      await recordTaskAudit(tx, audited, "task.update", changes)
    }
    if (linked) await recordTaskAudit(tx, audited, "task.pr", [linked])
    if (moved) await recordTaskAudit(tx, audited, "task.move", [moved])
    return { taskId: input.taskId, changed: true }
  })
}

/**
 * Aprovar, Devolver and Concluir: the status moves only from where the action
 * applies. A comment is the reason of a return and travels in the history.
 */
export async function reviewTask(input: {
  organizationId: string
  taskId: string
  actor: Actor
  action: DedicatedAction
  comment?: string | undefined
}) {
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  const to: TaskStatus =
    input.action === "approve"
      ? "approved"
      : input.action === "return"
        ? "todo"
        : "done"
  return getDb().transaction(async (tx) => {
    const current = await lockTask(tx, scope)
    if (!canDo(input.action, current.status)) {
      invalidStatus(whyNot(input.action, current.status))
    }
    await tx
      .update(tasks)
      .set({
        status: to,
        statusChangedAt: new Date(),
        updatedAt: new Date(),
        ...NO_CLAIM,
      })
      .where(eq(tasks.id, input.taskId))
    await insertEvents(tx, { ...scope, actor: input.actor }, [
      {
        kind: "status",
        body: input.action === "return" ? input.comment : null,
        data: {
          from: current.status,
          to,
          ...(input.action === "return" ? { returned: true } : {}),
        },
      },
    ])
    await recordTaskAudit(
      tx,
      { ...scope, actor: input.actor },
      input.action === "approve"
        ? "task.approve"
        : input.action === "return"
          ? "task.return"
          : "task.complete",
      [statusChange(current.status, to)]
    )
    return { taskId: input.taskId, from: current.status, to }
  })
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

/**
 * A comment. When the author is the agent holding the claim it also counts as
 * a sign of life: the lease renews.
 */
export async function addComment(input: {
  organizationId: string
  taskId: string
  actor: Actor
  body: string
}) {
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  const keyId = input.actor.type === "agent" ? input.actor.keyId : null
  return getDb().transaction(async (tx) => {
    const holds = keyId
      ? sql`${tasks.status} = 'doing' and ${tasks.claimedByKeyId} = ${keyId}`
      : sql`false`
    const [row] = await tx
      .update(tasks)
      .set({
        updatedAt: new Date(),
        leaseExpiresAt: sql`case when ${holds} then ${leaseEnd} else ${tasks.leaseExpiresAt} end`,
        lastSignalAt: sql`case when ${holds} then now() else ${tasks.lastSignalAt} end`,
      })
      .where(
        and(
          eq(tasks.id, input.taskId),
          eq(tasks.organizationId, input.organizationId)
        )
      )
      .returning({ id: tasks.id })
    if (!row) return notFound()
    const [event] = await insertEvents(tx, { ...scope, actor: input.actor }, [
      { kind: "comment", body: input.body },
    ])
    return { taskId: input.taskId, event: event ? wireEvent(event) : null }
  })
}

// ---------------------------------------------------------------------------
// Agents: claim, heartbeat, link, submit, release, complete
// ---------------------------------------------------------------------------

type AgentActor = Extract<Actor, { type: "agent" }>

export type ClaimResult = {
  taskId: string
  leaseExpiresAt: string
  /** The claim renewed one this key already held (no new "claimed" entry). */
  renewed: boolean
}

type ClaimedRow = {
  id: string
  lease_expires_at: string
  prev_status: TaskStatus
  prev_key: string | null
  prev_holder: string | null
}

/**
 * Takes a task: ONE statement locks the row and moves it to "doing" with a
 * fresh lease, only when it is "A fazer", when its lease had already
 * expired (the sweep just has not run yet), or when this same key holds it.
 */
export async function claimTask(input: {
  organizationId: string
  taskId: string
  actor: AgentActor
}): Promise<ClaimResult> {
  const { actor } = input
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  return getDb().transaction(async (tx) => {
    const rows = await tx.execute<ClaimedRow>(sql`
      with cur as (
        select id, status, claimed_by_key_id, claimed_by_name, lease_expires_at
        from tasks
        where id = ${input.taskId} and organization_id = ${input.organizationId}
        for update
      )
      update tasks t set
        status = 'doing',
        claimed_by_key_id = ${actor.keyId},
        claimed_by_name = ${actor.name},
        claimed_by_avatar = ${JSON.stringify(actor.avatar)}::jsonb,
        claimed_by_client = ${actor.client ? JSON.stringify(actor.client) : null}::jsonb,
        lease_expires_at = ${leaseEnd},
        last_signal_at = now(),
        status_changed_at = case when cur.status = 'doing' then t.status_changed_at else now() end,
        updated_at = now()
      from cur
      where t.id = cur.id and (
        cur.status = 'todo'
        or (cur.status = 'doing' and (
          cur.claimed_by_key_id = ${actor.keyId} or cur.lease_expires_at < now()
        ))
      )
      returning t.id, ${iso(sql`t.lease_expires_at`)} as lease_expires_at,
        cur.status as prev_status, cur.claimed_by_key_id as prev_key,
        cur.claimed_by_name as prev_holder
    `)
    const claimed = rows[0]
    if (!claimed) return explainClaimFailure(tx, scope)

    const renewed =
      claimed.prev_status === "doing" && claimed.prev_key === actor.keyId
    const events: NewEvent[] = []
    if (claimed.prev_status === "doing" && !renewed) {
      // The old holder's lease ran out before the sweep got to it.
      events.push({
        kind: "lease_expired",
        data: { holder: claimed.prev_holder ?? "?" },
      })
    }
    if (!renewed) {
      events.push({
        kind: "claimed",
        data: { from: claimed.prev_status, to: "doing" },
      })
    }
    await insertEvents(tx, { ...scope, actor }, events)
    if (!renewed) {
      await recordTaskAudit(tx, { ...scope, actor }, "task.claim", [
        statusChange(claimed.prev_status, "doing"),
      ])
    }
    return {
      taskId: input.taskId,
      leaseExpiresAt: claimed.lease_expires_at,
      renewed,
    }
  })
}

async function explainClaimFailure(tx: Executor, scope: Scope): Promise<never> {
  const [row] = await tx
    .select({
      status: tasks.status,
      holder: tasks.claimedByName,
      leaseExpiresAt: iso(tasks.leaseExpiresAt),
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.id, scope.taskId),
        eq(tasks.organizationId, scope.organizationId)
      )
    )
  if (!row) return notFound()
  if (row.status === "doing") {
    throw new ApiError(
      409,
      "ALREADY_CLAIMED",
      row.holder
        ? `Someone else holds this task: ${row.holder} until ${row.leaseExpiresAt}. Pick another "A fazer" task with list_tasks; if they stop sending signals the lease expires and the task returns to "A fazer".`
        : 'A person moved this task to "Em andamento" by hand, so it is not available. Pick another "A fazer" task with list_tasks.'
    )
  }
  throw new ApiError(
    409,
    "NOT_AVAILABLE",
    `This task is "${STATUS_LABEL[row.status]}", not "A fazer", so it cannot be claimed. Use list_tasks to find tasks that are waiting.`
  )
}

/** The task row, locked, when `actor` is the agent holding its claim. */
async function lockHeldTask(
  tx: Executor,
  scope: Scope,
  actor: AgentActor,
  doing: string
) {
  const current = await lockTask(tx, scope)
  if (current.status !== "doing" || current.claimedByKeyId !== actor.keyId) {
    throw notHeld(current, doing)
  }
  return current
}

function notHeld(
  current: {
    status: TaskStatus
    claimedByKeyId: string | null
    claimedByName: string | null
  },
  doing: string
) {
  if (current.status === "doing" && current.claimedByName) {
    return new ApiError(
      409,
      "NOT_HELD",
      `You cannot ${doing}: ${current.claimedByName} holds this task now. Your lease expired and someone else claimed it. Stop working on it and pick another with list_tasks.`
    )
  }
  if (current.status === "todo") {
    return new ApiError(
      409,
      "NOT_HELD",
      `You cannot ${doing}: the task is back in "A fazer" (your lease expired, or it was released). Call claim_task to take it again, then continue.`
    )
  }
  return new ApiError(
    409,
    "NOT_HELD",
    `You cannot ${doing}: the task is "${STATUS_LABEL[current.status]}" and you do not hold a claim on it. Read it with get_task to see its history.`
  )
}

/**
 * A sign of life: renews the lease. One UPDATE guarded by the claim; with a
 * note it also writes a `progress` entry (a bare heartbeat writes nothing).
 */
export async function heartbeat(input: {
  organizationId: string
  taskId: string
  actor: AgentActor
  note?: string | undefined
}) {
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  const { actor, note } = input
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .update(tasks)
      .set({
        leaseExpiresAt: leaseEnd,
        lastSignalAt: sql`now()`,
        // A live claim follows its key: a rename or a new picture shows at once.
        claimedByName: actor.name,
        claimedByAvatar: actor.avatar,
        claimedByClient: actor.client,
        ...(note ? { updatedAt: new Date() } : {}),
      })
      .where(
        and(
          eq(tasks.id, input.taskId),
          eq(tasks.organizationId, input.organizationId),
          eq(tasks.status, "doing"),
          eq(tasks.claimedByKeyId, actor.keyId)
        )
      )
      .returning({ leaseExpiresAt: iso(tasks.leaseExpiresAt) })
    if (!row) {
      const current = await lockTask(tx, scope)
      throw notHeld(current, "send a heartbeat")
    }
    if (note)
      await insertEvents(tx, { ...scope, actor }, [
        { kind: "progress", body: note },
      ])
    return { taskId: input.taskId, leaseExpiresAt: row.leaseExpiresAt ?? "" }
  })
}

/** Links the pull request to a task the agent holds (also a sign of life). */
export async function linkPr(input: {
  organizationId: string
  taskId: string
  actor: AgentActor
  url: string
}) {
  const url = normalizePrUrl(input.url)
  if (!url) throw invalidPrUrl()
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  return getDb().transaction(async (tx) => {
    const current = await lockHeldTask(
      tx,
      scope,
      input.actor,
      "link a pull request"
    )
    if (current.prUrl !== url) {
      await tx
        .update(tasks)
        .set({ prUrl: url, updatedAt: new Date() })
        .where(eq(tasks.id, input.taskId))
      await insertEvents(tx, { ...scope, actor: input.actor }, [
        { kind: "pr_linked", data: { url } },
      ])
      await recordTaskAudit(tx, { ...scope, actor: input.actor }, "task.pr", [
        { field: "pr", from: current.prUrl, to: url },
      ])
    }
    await tx
      .update(tasks)
      .set({ leaseExpiresAt: leaseEnd, lastSignalAt: sql`now()` })
      .where(eq(tasks.id, input.taskId))
    return { taskId: input.taskId, url }
  })
}

export function invalidPrUrl() {
  return new ApiError(
    400,
    "INVALID_PR_URL",
    "The pull request URL must look like https://github.com/OWNER/REPO/pull/123"
  )
}

/** "doing" -> "review", with a PR. Clears the claim. */
export async function submitForReview(input: {
  organizationId: string
  taskId: string
  actor: AgentActor
  prUrl?: string | undefined
  summary: string
}) {
  const passed = input.prUrl === undefined ? null : normalizePrUrl(input.prUrl)
  if (input.prUrl !== undefined && !passed) throw invalidPrUrl()
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  return getDb().transaction(async (tx) => {
    const current = await lockHeldTask(
      tx,
      scope,
      input.actor,
      "submit it for review"
    )
    const url = passed ?? current.prUrl
    if (!url) {
      throw new ApiError(
        400,
        "PR_REQUIRED",
        "Link the pull request first: call link_pr with the PR URL (or pass prUrl to submit_for_review), then submit again."
      )
    }
    await tx
      .update(tasks)
      .set({
        status: "review",
        prUrl: url,
        statusChangedAt: new Date(),
        updatedAt: new Date(),
        ...NO_CLAIM,
      })
      .where(eq(tasks.id, input.taskId))
    const events: NewEvent[] = []
    if (current.prUrl !== url) events.push({ kind: "pr_linked", data: { url } })
    events.push({
      kind: "status",
      body: input.summary,
      data: { from: "doing", to: "review" },
    })
    await insertEvents(tx, { ...scope, actor: input.actor }, events)
    const audited = { ...scope, actor: input.actor }
    if (current.prUrl !== url) {
      await recordTaskAudit(tx, audited, "task.pr", [
        { field: "pr", from: current.prUrl, to: url },
      ])
    }
    await recordTaskAudit(tx, audited, "task.submit", [
      statusChange("doing", "review"),
    ])
    return { taskId: input.taskId, prUrl: url }
  })
}

/** Gives the task back: "doing" -> "A fazer", with the reason in the history. */
export async function releaseTask(input: {
  organizationId: string
  taskId: string
  actor: AgentActor
  reason: string
}) {
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  return getDb().transaction(async (tx) => {
    const current = await lockHeldTask(tx, scope, input.actor, "release it")
    await tx
      .update(tasks)
      .set({
        status: "todo",
        statusChangedAt: new Date(),
        updatedAt: new Date(),
        ...NO_CLAIM,
      })
      .where(eq(tasks.id, input.taskId))
    await insertEvents(tx, { ...scope, actor: input.actor }, [
      {
        kind: "released",
        body: input.reason,
        data: { from: current.status, to: "todo" },
      },
    ])
    await recordTaskAudit(
      tx,
      { ...scope, actor: input.actor },
      "task.release",
      [statusChange(current.status, "todo")]
    )
    return { taskId: input.taskId }
  })
}

/** An agent closes an approved task once its PR is merged. */
export async function completeAsAgent(input: {
  organizationId: string
  taskId: string
  actor: AgentActor
}) {
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  return getDb().transaction(async (tx) => {
    const current = await lockTask(tx, scope)
    if (current.status !== "approved") {
      throw new ApiError(
        409,
        "INVALID_STATUS",
        `Only an approved task can be completed, and this one is "${STATUS_LABEL[current.status]}". ${
          current.status === "review"
            ? "A person still has to approve it in the app."
            : "Read it with get_task."
        }`
      )
    }
    await tx
      .update(tasks)
      .set({
        status: "done",
        statusChangedAt: new Date(),
        updatedAt: new Date(),
        ...NO_CLAIM,
      })
      .where(eq(tasks.id, input.taskId))
    await insertEvents(tx, { ...scope, actor: input.actor }, [
      { kind: "status", data: { from: "approved", to: "done" } },
    ])
    await recordTaskAudit(
      tx,
      { ...scope, actor: input.actor },
      "task.complete",
      [statusChange("approved", "done")]
    )
    return { taskId: input.taskId }
  })
}
