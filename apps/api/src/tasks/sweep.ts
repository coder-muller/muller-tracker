import { and, eq, lt, sql } from "drizzle-orm"

import { getDb } from "../db"
import { taskEvents, tasks } from "../db/schema"
import { anyOf } from "../workspaces/db"
import { eventRow, SYSTEM_ACTOR } from "./actor"
import { announceTasksFromAgent } from "./announce"
import { recordTaskAudit, statusChange } from "./audit"

/** Any number all the processes of this app agree on: "the lease sweep". */
export const SWEEP_LOCK_KEY = 7_246_001
const SWEEP_EVERY_MS = 60_000
/** A burst bigger than this finishes on the next minute's run. */
const SWEEP_BATCH = 500

export type SweepResult = {
  /** Another process held the lock, so this one did nothing. */
  skipped: boolean
  /** Tasks sent back to "A fazer", by workspace. */
  released: Map<string, string[]>
}

/**
 * Sends every "doing" task whose lease ran out back to "A fazer", with a
 * `lease_expired` history entry written by the system. One transaction, behind
 * a Postgres advisory lock: when several API processes run, only one sweeps
 * at a time and the others skip that tick. Rows are also taken with SKIP
 * LOCKED, so a heartbeat or claim that holds a task wins and the task is left
 * for the next run.
 */
export async function sweepExpiredLeases(): Promise<SweepResult> {
  const released = new Map<string, string[]>()
  const releasedProjects = new Map<string, Set<string>>()
  const skipped = await getDb().transaction(async (tx) => {
    const [lock] = await tx.execute<{ locked: boolean }>(
      sql`select pg_try_advisory_xact_lock(${SWEEP_LOCK_KEY}) as locked`
    )
    if (!lock?.locked) return true

    const due = await tx
      .select({
        id: tasks.id,
        organizationId: tasks.organizationId,
        projectId: tasks.projectId,
        holder: tasks.claimedByName,
      })
      .from(tasks)
      .where(
        and(eq(tasks.status, "doing"), lt(tasks.leaseExpiresAt, sql`now()`))
      )
      .orderBy(tasks.leaseExpiresAt)
      .limit(SWEEP_BATCH)
      .for("update", { skipLocked: true })
    if (due.length === 0) return false

    await tx
      .update(tasks)
      .set({
        status: "todo",
        claimedByKeyId: null,
        claimedByName: null,
        claimedByAvatar: null,
        claimedByClient: null,
        leaseExpiresAt: null,
        statusChangedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        anyOf(
          tasks.id,
          due.map((row) => row.id)
        )
      )
    const at = new Date()
    await tx.insert(taskEvents).values(
      due.map((row) =>
        eventRow(
          {
            organizationId: row.organizationId,
            taskId: row.id,
            actor: SYSTEM_ACTOR,
          },
          {
            kind: "lease_expired",
            data: { holder: row.holder ?? "?", from: "doing", to: "todo" },
          },
          at
        )
      )
    )
    for (const row of due) {
      // Rare and one a minute at most: a statement each keeps the code plain.
      // oxlint-disable-next-line eslint/no-await-in-loop
      await recordTaskAudit(
        tx,
        {
          organizationId: row.organizationId,
          taskId: row.id,
          actor: SYSTEM_ACTOR,
        },
        "task.expire",
        [statusChange("doing", "todo")],
        row.holder ? { holder: row.holder } : {}
      )
      released.set(row.organizationId, [
        ...(released.get(row.organizationId) ?? []),
        row.id,
      ])
      const projects = releasedProjects.get(row.organizationId) ?? new Set()
      projects.add(row.projectId)
      releasedProjects.set(row.organizationId, projects)
    }
    return false
  })

  for (const [organizationId, ids] of released) {
    announceTasksFromAgent(
      organizationId,
      [...(releasedProjects.get(organizationId) ?? [])],
      ids,
      { counts: true, audit: true }
    )
  }
  return { skipped, released }
}

let timer: ReturnType<typeof setInterval> | undefined
let running = false

/**
 * Runs the sweep every minute in this process. Failures are logged and the
 * next tick tries again; a run still going is never started twice.
 */
async function tick() {
  if (running) return
  running = true
  try {
    await sweepExpiredLeases()
  } catch (error) {
    console.error(
      "[tasks] lease sweep failed:",
      error instanceof Error ? error.name : "unknown"
    )
  } finally {
    running = false
  }
}

export function startLeaseSweep() {
  if (timer) return
  timer = setInterval(() => void tick(), SWEEP_EVERY_MS)
  // The sweep must never keep a stopping process alive.
  timer.unref()
  // Leases that expired while the process was down are released right away.
  void tick()
}
