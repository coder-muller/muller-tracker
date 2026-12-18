import { and, eq, isNull, sql } from "drizzle-orm"

import { getDb } from "../db"
import { projects, taskEvents, tasks } from "../db/schema"
import { ApiError } from "../http/errors"
import type { Executor } from "../workspaces/db"
import type { AuditChange } from "../audit/shared"
import { scopeCondition, type ProjectScope } from "../workspaces/project-scope"
import { eventRow, SYSTEM_ACTOR, type Actor, type NewEvent } from "./actor"
import {
  alreadyMergedNote,
  mergeNote,
  type MergeMethod,
} from "../github/shared"
import { readHeadSha } from "../github/status"
import { announceTasksFromAgent } from "./announce"
import { recordTaskAudit, statusChange } from "./audit"
import { insertDelivery, type DeliveryContent } from "./deliveries"
import { newId } from "./ids"
import { iso, notFound } from "./queries"
import {
  LEASE_MS,
  normalizePrUrl,
  STATUS_LABEL,
  taskCode,
  type Priority,
  type TaskEventData,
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
      // The sweep's own test: a lease that ran out is gone, whether or not
      // the sweep has been by yet.
      lapsed: sql<boolean>`(${tasks.status} = 'doing' and ${tasks.leaseExpiresAt} <= now())`,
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

/**
 * Does what the sweep does to a lease that ran out, in the caller's
 * transaction: the task goes back to "A fazer" and the system writes the
 * history entry and the audit entry for the holder.
 */
async function expireLease(tx: Executor, scope: Scope, holder: string | null) {
  await tx
    .update(tasks)
    .set({
      status: "todo",
      statusChangedAt: new Date(),
      updatedAt: new Date(),
      ...NO_CLAIM,
    })
    .where(eq(tasks.id, scope.taskId))
  await insertEvents(tx, { ...scope, actor: SYSTEM_ACTOR }, [
    {
      kind: "lease_expired",
      data: { holder: holder ?? "?", from: "doing", to: "todo" },
    },
  ])
  await recordTaskAudit(
    tx,
    { ...scope, actor: SYSTEM_ACTOR },
    "task.expire",
    [statusChange("doing", "todo")],
    holder ? { holder } : {}
  )
}

/** What a status change clears: a claim only lives while a task is "doing". */
const NO_CLAIM = {
  claimedByKeyId: null,
  claimedByName: null,
  claimedByAvatar: null,
  claimedByClient: null,
  leaseExpiresAt: null,
} as const

/**
 * The head of the task's pull request now (the one in `prUrl`, or else the
 * linked one), read before the transaction: GitHub is never called while a
 * row is locked. Null when the app cannot read it.
 */
async function headShaOf(
  scope: Scope,
  prUrl: string | null | undefined
): Promise<string | null> {
  let url = prUrl
  if (url === undefined) {
    const [row] = await getDb()
      .select({ prUrl: tasks.prUrl })
      .from(tasks)
      .where(
        and(
          eq(tasks.id, scope.taskId),
          eq(tasks.organizationId, scope.organizationId)
        )
      )
    url = row?.prUrl ?? null
  }
  return readHeadSha(scope.organizationId, url)
}

function invalidStatus(message: string): never {
  throw new ApiError(409, "INVALID_STATUS", message)
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

export async function createTask(input: {
  organizationId: string
  projectId: string
  /** What the actor may see: a project outside it is "not found". */
  scope: ProjectScope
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
          isNull(projects.archivedAt),
          scopeCondition(projects.id, input.scope)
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

export type UpdateTaskResult = {
  taskId: string
  changed: boolean
  /** The task fields the edit changed: "title", "description", "priority". */
  fields: string[]
}

/**
 * An agent edits a task only while it is still open for work: not in review,
 * approved or done, and not while another agent holds a live lease on it.
 * People edit freely.
 */
function refuseAgentEdit(
  current: {
    status: TaskStatus
    claimedByKeyId: string | null
    claimedByName: string | null
    leaseExpiresAt: Date | null
  },
  actor: AgentActor
) {
  if (
    current.status === "review" ||
    current.status === "approved" ||
    current.status === "done"
  ) {
    throw new ApiError(
      409,
      "NOT_EDITABLE",
      `You cannot edit this task: it is "${STATUS_LABEL[current.status]}" and a person has the final word on its text. Use comment to suggest a change.`
    )
  }
  if (
    current.status === "doing" &&
    current.claimedByKeyId !== null &&
    current.claimedByKeyId !== actor.keyId &&
    current.leaseExpiresAt !== null &&
    current.leaseExpiresAt > new Date()
  ) {
    throw new ApiError(
      409,
      "NOT_EDITABLE",
      `You cannot edit this task: ${current.claimedByName ?? "another agent"} holds it now. Use comment to tell them or the people what should change.`
    )
  }
}

/** Applies an edit and writes what changed to the history. */
export async function updateTask(input: {
  organizationId: string
  taskId: string
  actor: Actor
  patch: TaskPatch
}): Promise<UpdateTaskResult> {
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  // Entering "Para revisar" by hand records the head the person is about to review.
  const reviewHeadSha =
    input.patch.status === "review"
      ? await headShaOf(scope, input.patch.prUrl)
      : null
  return getDb().transaction(async (tx) => {
    const current = await lockTask(tx, scope)
    if (input.actor.type === "agent") refuseAgentEdit(current, input.actor)
    const { patch } = input
    const set: Partial<typeof tasks.$inferInsert> = {}
    const events: NewEvent[] = []
    const fields: string[] = []
    const previous: NonNullable<TaskEventData["previous"]> = {}
    const changes: AuditChange[] = []
    let moved: AuditChange | null = null

    if (patch.title !== undefined && patch.title !== current.title) {
      set.title = patch.title
      previous.title = current.title
      fields.push("title")
      changes.push({ field: "title", from: current.title, to: patch.title })
    }
    if (
      patch.description !== undefined &&
      patch.description !== current.description
    ) {
      set.description = patch.description
      previous.description = current.description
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
    if (fields.length > 0) {
      const hasPrevious =
        previous.title !== undefined || previous.description !== undefined
      events.push({
        kind: "edited",
        data: hasPrevious ? { fields, previous } : { fields },
      })
    }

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
      if (patch.status === "review") set.reviewHeadSha = reviewHeadSha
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

    if (events.length === 0)
      return { taskId: input.taskId, changed: false, fields: [] }

    set.updatedAt = new Date()
    await tx.update(tasks).set(set).where(eq(tasks.id, input.taskId))
    await insertEvents(tx, { ...scope, actor: input.actor }, events)
    const audited = { ...scope, actor: input.actor }
    if (changes.length > 0) {
      await recordTaskAudit(tx, audited, "task.update", changes)
    }
    if (linked) await recordTaskAudit(tx, audited, "task.pr", [linked])
    if (moved) {
      // The same decisions as the Aprovar and Concluir buttons, whichever way made.
      const action =
        patch.status === "approved"
          ? "task.approve"
          : patch.status === "done"
            ? "task.complete"
            : "task.move"
      await recordTaskAudit(tx, audited, action, [moved])
    }
    return { taskId: input.taskId, changed: true, fields }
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
  const outcome = await getDb().transaction(async (tx) => {
    let leaseEnded = false
    if (keyId) {
      const current = await lockTask(tx, scope)
      if (current.lapsed && current.claimedByKeyId === keyId) {
        // The lease is already gone: end it the way the sweep would. The
        // comment still counts (anyone may comment), it just renews nothing.
        await expireLease(tx, scope, current.claimedByName)
        leaseEnded = true
      }
    }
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
      .returning({ id: tasks.id, projectId: tasks.projectId })
    if (!row) return notFound()
    const [event] = await insertEvents(tx, { ...scope, actor: input.actor }, [
      { kind: "comment", body: input.body },
    ])
    return {
      taskId: input.taskId,
      projectId: row.projectId,
      event: event ? wireEvent(event) : null,
      leaseEnded,
    }
  })
  if (outcome.leaseEnded) {
    announceTasksFromAgent(
      input.organizationId,
      [outcome.projectId],
      [input.taskId],
      {
        counts: true,
        audit: true,
      }
    )
  }
  return outcome
}

/**
 * Tells the workspace the lease ended (the transaction that ended it is
 * committed) and gives back the error the agent must see.
 */
function lapsedError(
  organizationId: string,
  projectId: string,
  taskId: string,
  error: ApiError
) {
  announceTasksFromAgent(organizationId, [projectId], [taskId], {
    counts: true,
    audit: true,
  })
  return error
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
  prev_lapsed: boolean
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
        select id, status, claimed_by_key_id, claimed_by_name, lease_expires_at,
          (status = 'doing' and lease_expires_at <= now()) as lapsed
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
        status_changed_at = case when cur.status = 'doing' and not cur.lapsed then t.status_changed_at else now() end,
        updated_at = now()
      from cur
      where t.id = cur.id and (
        cur.status = 'todo'
        or (cur.status = 'doing' and (
          cur.claimed_by_key_id = ${actor.keyId} or cur.lapsed
        ))
      )
      returning t.id, ${iso(sql`t.lease_expires_at`)} as lease_expires_at,
        cur.status as prev_status, cur.claimed_by_key_id as prev_key,
        cur.claimed_by_name as prev_holder, cur.lapsed as prev_lapsed
    `)
    const claimed = rows[0]
    if (!claimed) return explainClaimFailure(tx, scope)

    // Only a live claim of this key renews: one that ran out is expired for
    // its holder too, and this call starts a new claim.
    const renewed =
      claimed.prev_status === "doing" &&
      claimed.prev_key === actor.keyId &&
      !claimed.prev_lapsed
    if (claimed.prev_lapsed) {
      // The old holder's lease ran out before the sweep got to it.
      await insertEvents(tx, { ...scope, actor: SYSTEM_ACTOR }, [
        {
          kind: "lease_expired",
          data: {
            holder: claimed.prev_holder ?? "?",
            from: "doing",
            to: "todo",
          },
        },
      ])
      await recordTaskAudit(
        tx,
        { ...scope, actor: SYSTEM_ACTOR },
        "task.expire",
        [statusChange("doing", "todo")],
        claimed.prev_holder ? { holder: claimed.prev_holder } : {}
      )
    }
    const events: NewEvent[] = []
    if (!renewed) {
      events.push({
        kind: "claimed",
        data: {
          from: claimed.prev_lapsed ? "todo" : claimed.prev_status,
          to: "doing",
        },
      })
    }
    await insertEvents(tx, { ...scope, actor }, events)
    if (!renewed) {
      await recordTaskAudit(tx, { ...scope, actor }, "task.claim", [
        statusChange(
          claimed.prev_lapsed ? "todo" : claimed.prev_status,
          "doing"
        ),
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

/**
 * Runs `run` in a transaction on the task row, locked, when `actor` is the
 * agent holding its claim. A lease that ran out counts as lost: the task is
 * released and audited as the sweep would, that commits, and the caller gets
 * the "not held" error (so the release is never rolled back with it).
 */
async function whileHeld<T>(
  scope: Scope,
  actor: AgentActor,
  doing: string,
  run: (
    tx: Executor,
    current: Awaited<ReturnType<typeof lockTask>>
  ) => Promise<T>
): Promise<T> {
  const outcome = await getDb().transaction(async (tx) => {
    const current = await lockTask(tx, scope)
    if (current.lapsed) {
      await expireLease(tx, scope, current.claimedByName)
      return {
        error: notHeld({ ...current, status: "todo" }, doing),
        projectId: current.projectId,
      }
    }
    if (current.status !== "doing" || current.claimedByKeyId !== actor.keyId) {
      throw notHeld(current, doing)
    }
    return {
      error: null,
      projectId: current.projectId,
      value: await run(tx, current),
    }
  })
  if (outcome.error) {
    throw lapsedError(
      scope.organizationId,
      outcome.projectId,
      scope.taskId,
      outcome.error
    )
  }
  return outcome.value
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
  return whileHeld(scope, actor, "send a heartbeat", async (tx) => {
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
      .where(eq(tasks.id, input.taskId))
      .returning({ leaseExpiresAt: iso(tasks.leaseExpiresAt) })
    if (note)
      await insertEvents(tx, { ...scope, actor }, [
        { kind: "progress", body: note },
      ])
    return { taskId: input.taskId, leaseExpiresAt: row?.leaseExpiresAt ?? "" }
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
  return whileHeld(
    scope,
    input.actor,
    "link a pull request",
    async (tx, current) => {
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
    }
  )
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
  /** What changed (Markdown): the history keeps it, and so does the delivery. */
  summary: string
  /** The rest of the delivery; a call with only a summary still makes one. */
  delivery?: Partial<Omit<DeliveryContent, "summary">> | undefined
}) {
  const delivery: DeliveryContent = {
    summary: input.summary,
    verified: input.delivery?.verified ?? [],
    notVerified: input.delivery?.notVerified ?? [],
    notes: input.delivery?.notes ?? null,
    images: input.delivery?.images ?? [],
  }
  const passed = input.prUrl === undefined ? null : normalizePrUrl(input.prUrl)
  if (input.prUrl !== undefined && !passed) throw invalidPrUrl()
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  // Without a prUrl the saved (linked) one is the PR being submitted.
  const reviewHeadSha = await headShaOf(
    scope,
    input.prUrl === undefined ? undefined : passed
  )
  return whileHeld(
    scope,
    input.actor,
    "submit it for review",
    async (tx, current) => {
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
          // Null when the app cannot read the PR (or it is another one than read).
          reviewHeadSha:
            url === passed || passed === null ? reviewHeadSha : null,
          statusChangedAt: new Date(),
          updatedAt: new Date(),
          ...NO_CLAIM,
        })
        .where(eq(tasks.id, input.taskId))
      const events: NewEvent[] = []
      if (current.prUrl !== url)
        events.push({ kind: "pr_linked", data: { url } })
      events.push({
        kind: "status",
        body: delivery.summary,
        data: { from: "doing", to: "review" },
      })
      await insertEvents(tx, { ...scope, actor: input.actor }, events)
      const audited = { ...scope, actor: input.actor }
      const { round } = await insertDelivery(tx, audited, delivery)
      if (current.prUrl !== url) {
        await recordTaskAudit(tx, audited, "task.pr", [
          { field: "pr", from: current.prUrl, to: url },
        ])
      }
      await recordTaskAudit(
        tx,
        audited,
        "task.submit",
        [statusChange("doing", "review")],
        delivery.images.length > 0 ? { count: delivery.images.length } : {}
      )
      return { taskId: input.taskId, prUrl: url, round }
    }
  )
}

/** Gives the task back: "doing" -> "A fazer", with the reason in the history. */
export async function releaseTask(input: {
  organizationId: string
  taskId: string
  actor: AgentActor
  reason: string
}) {
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  return whileHeld(scope, input.actor, "release it", async (tx, current) => {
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

// ---------------------------------------------------------------------------
// Merge: approve (when asked) and complete, after GitHub accepted the merge
// ---------------------------------------------------------------------------

/**
 * Records a merge that already happened on GitHub: approves first when the
 * task was "Para revisar", moves it to "Concluído", and writes the history
 * and the (high risk) audit entry, all in one transaction. A task someone
 * moved meanwhile keeps its status; the merge is still written down.
 */
export async function completeMergedTask(input: {
  organizationId: string
  taskId: string
  actor: Actor
  approve: boolean
  merge: {
    owner: string
    repo: string
    number: number
    method: MergeMethod | null
    sha: string
    headSha: string
  }
}) {
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  const { merge } = input
  const note =
    merge.method === null
      ? alreadyMergedNote(merge.number, merge.sha)
      : mergeNote(merge.number, merge.method, merge.sha)
  return getDb().transaction(async (tx) => {
    const current = await lockTask(tx, scope)
    const audited = { ...scope, actor: input.actor }
    let status = current.status
    const events: NewEvent[] = []

    if (status === "review" && input.approve) {
      events.push({ kind: "status", data: { from: "review", to: "approved" } })
      await recordTaskAudit(tx, audited, "task.approve", [
        statusChange("review", "approved"),
      ])
      status = "approved"
    }
    const completes = status === "approved"
    if (completes) {
      events.push({
        kind: "status",
        body: note,
        data: { from: "approved", to: "done" },
      })
    } else {
      events.push({ kind: "comment", body: note })
    }
    const finalStatus: TaskStatus = completes ? "done" : status
    await tx
      .update(tasks)
      .set({
        updatedAt: new Date(),
        ...(finalStatus === current.status
          ? {}
          : { status: finalStatus, statusChangedAt: new Date(), ...NO_CLAIM }),
      })
      .where(eq(tasks.id, input.taskId))
    await insertEvents(tx, audited, events)
    await recordTaskAudit(
      tx,
      audited,
      "task.merge",
      completes ? [statusChange("approved", "done")] : [],
      {
        merge: {
          repo: `${merge.owner}/${merge.repo}`,
          number: merge.number,
          method: merge.method,
          sha: merge.sha,
          headSha: merge.headSha,
        },
      }
    )
    return { from: current.status, to: finalStatus }
  })
}

/**
 * A person looked at what was pushed after the review: the task's reviewed
 * head becomes `headSha` (the caller read it fresh from GitHub), so the
 * "the PR changed" blocker lifts. Only while the task waits for review or
 * for its merge. History and audit say who did it.
 */
export async function acceptReviewedHead(input: {
  organizationId: string
  taskId: string
  actor: Actor
  headSha: string
  prNumber: number
}) {
  const scope = { organizationId: input.organizationId, taskId: input.taskId }
  return getDb().transaction(async (tx) => {
    const current = await lockTask(tx, scope)
    if (current.status !== "review" && current.status !== "approved") {
      invalidStatus(
        `The task is "${STATUS_LABEL[current.status]}": only a task "Para revisar" or "Aprovado" has a reviewed head`
      )
    }
    const audited = { ...scope, actor: input.actor }
    await tx
      .update(tasks)
      .set({ reviewHeadSha: input.headSha, updatedAt: new Date() })
      .where(eq(tasks.id, input.taskId))
    await insertEvents(tx, audited, [
      {
        kind: "comment",
        body: `revisou as mudanças novas do PR #${input.prNumber}`,
      },
    ])
    await recordTaskAudit(tx, audited, "task.review_head")
    return { taskId: input.taskId }
  })
}
