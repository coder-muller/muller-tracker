/* oxlint-disable eslint/no-await-in-loop -- steps of a flow are sequential on purpose */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { eq, sql } from "drizzle-orm"

import { getDb } from "../db"
import { auditLog, tasks } from "../db/schema"
import type { Actor } from "./actor"
import {
  createTestWorkspace,
  read,
  type TestWorkspace,
} from "./integration-support"
import { listEvents, listTasks, loadTaskDetail } from "./queries"
import {
  addComment,
  claimTask,
  completeAsAgent,
  heartbeat,
  linkPr,
  releaseTask,
  submitForReview,
} from "./service"
import { LEASE_MS, type TaskDetail, type TaskRow } from "./shared"
import { SWEEP_LOCK_KEY, sweepExpiredLeases } from "./sweep"

/**
 * The agent's side of the flow against the real database: claims are leases,
 * only one agent wins, signals renew, silence expires, and a person's return
 * comment reaches the next agent.
 */
let ws: TestWorkspace
let projectId = ""

type Agent = Extract<Actor, { type: "agent" }>
const agentA = (): Agent => ({
  type: "agent",
  keyId: "key-a",
  userId: ws.userId,
  name: "Claude A",
  avatar: { palette: "oceano", icon: "robot" },
  client: { name: "claude-code", version: "2.1.0" },
})
const agentB = (): Agent => ({
  type: "agent",
  keyId: "key-b",
  userId: ws.userId,
  name: "Claude B",
  avatar: { palette: "brasa", icon: "bolt" },
  client: null,
})

beforeAll(async () => {
  ws = await createTestWorkspace("lease")
  const res = await ws.call("POST", "/workspaces/projects", {
    name: "Lease Lab",
    key: "LAB",
  })
  projectId = (await read<{ project: { id: string } }>(res)).project.id
})
afterAll(async () => {
  await ws.cleanup()
})

async function newTask(title = "Tarefa") {
  const res = await ws.call("POST", "/workspaces/tasks", { projectId, title })
  return (await read<{ task: TaskRow }>(res)).task.id
}

const scope = () => ({ organizationId: ws.workspaceId })
const detail = (taskId: string) => loadTaskDetail(ws.workspaceId, taskId, null)
const listed = async (taskId: string) =>
  (
    await listTasks(getDb(), {
      organizationId: ws.workspaceId,
      projectIds: null,
      statuses: ["doing"],
      limit: 200,
    })
  ).items.find((item) => item.id === taskId)
const kinds = async (taskId: string) =>
  (
    await listEvents(getDb(), {
      organizationId: ws.workspaceId,
      taskId,
      limit: 100,
    })
  ).items.map((event) => event.kind)

/** Pushes a lease's end into the past (or the near future) without waiting. */
async function setLease(taskId: string, seconds: number) {
  await getDb()
    .update(tasks)
    .set({ leaseExpiresAt: sql`now() + ${seconds}::int * interval '1 second'` })
    .where(eq(tasks.id, taskId))
}

async function rejection(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return error instanceof Error
      ? { message: error.message, code: Reflect.get(error, "code") as unknown }
      : { message: String(error), code: undefined }
  }
  throw new Error("expected a rejection")
}

describe("claim", () => {
  test("moves to doing with a 30 minute lease and says who holds it", async () => {
    const taskId = await newTask()
    const before = Date.now()
    const claim = await claimTask({ ...scope(), taskId, actor: agentA() })
    expect(claim.renewed).toBe(false)
    const lease = new Date(claim.leaseExpiresAt).getTime()
    expect(lease - before).toBeGreaterThan(LEASE_MS - 5_000)
    expect(lease - before).toBeLessThan(LEASE_MS + 5_000)

    const task = await detail(taskId)
    expect(task.status).toBe("doing")
    expect(task.working).toBe(true)
    expect(task.claim?.name).toBe("Claude A")
    expect(await kinds(taskId)).toEqual(["claimed", "created"])
  })

  test("the list row says when the claim started and the last signal", async () => {
    const taskId = await newTask()
    const before = Date.now()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    const row = await listed(taskId)
    expect(row?.working).toBe(true)
    // Within a few seconds: the database and this test may not share a clock.
    expect(Date.parse(row?.claimedAt ?? "")).toBeGreaterThan(before - 5_000)
    expect(row?.lastSignalAt).not.toBeNull()
  })

  test("a second claim fails and says who holds it", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    const failure = await rejection(
      claimTask({ ...scope(), taskId, actor: agentB() })
    )
    expect(failure.code).toBe("ALREADY_CLAIMED")
    expect(failure.message).toContain("Claude A")
    expect((await detail(taskId)).claim?.name).toBe("Claude A")
  })

  test("only one of many simultaneous claims wins", async () => {
    const taskId = await newTask()
    const attempts = await Promise.allSettled(
      Array.from({ length: 8 }, (_, index) =>
        claimTask({
          ...scope(),
          taskId,
          actor: {
            ...agentA(),
            keyId: `racer-${index}`,
            name: `Racer ${index}`,
          },
        })
      )
    )
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1)
    expect(attempts.filter((a) => a.status === "rejected")).toHaveLength(7)
    expect(
      (await kinds(taskId)).filter((kind) => kind === "claimed")
    ).toHaveLength(1)
  })

  test("claiming again with the same key renews instead of failing", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    await setLease(taskId, 60)
    const again = await claimTask({ ...scope(), taskId, actor: agentA() })
    expect(again.renewed).toBe(true)
    expect(
      new Date(again.leaseExpiresAt).getTime() - Date.now()
    ).toBeGreaterThan(LEASE_MS - 5_000)
    expect(await kinds(taskId)).toEqual(["claimed", "created"])
  })

  test("only a task waiting in A fazer can be claimed", async () => {
    const taskId = await newTask()
    await ws.call("PATCH", `/workspaces/tasks/${taskId}`, { status: "review" })
    const failure = await rejection(
      claimTask({ ...scope(), taskId, actor: agentA() })
    )
    expect(failure.code).toBe("NOT_AVAILABLE")
    const missing = await rejection(
      claimTask({ ...scope(), taskId: crypto.randomUUID(), actor: agentA() })
    )
    expect(missing.code).toBe("NOT_FOUND")
  })
})

describe("signals renew the lease", () => {
  test("a bare heartbeat renews and writes no history; a note writes progress", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    await setLease(taskId, 120)

    const bare = await heartbeat({ ...scope(), taskId, actor: agentA() })
    expect(
      new Date(bare.leaseExpiresAt).getTime() - Date.now()
    ).toBeGreaterThan(LEASE_MS - 5_000)
    expect(await kinds(taskId)).toEqual(["claimed", "created"])

    await heartbeat({
      ...scope(),
      taskId,
      actor: agentA(),
      note: "Escrevendo os testes",
    })
    expect(await kinds(taskId)).toEqual(["progress", "claimed", "created"])
    expect((await detail(taskId)).claim?.lastSignalAt).toBeString()
  })

  test("a comment from the holder renews; one from a person does not", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })

    await setLease(taskId, 120)
    await addComment({
      ...scope(),
      taskId,
      actor: { type: "user", userId: ws.userId, name: ws.userName },
      body: "Como está?",
    })
    const stillShort = await detail(taskId)
    expect(
      new Date(stillShort.claim?.leaseExpiresAt ?? 0).getTime() - Date.now()
    ).toBeLessThan(130_000)

    await addComment({
      ...scope(),
      taskId,
      actor: agentA(),
      body: "Quase pronto",
    })
    const renewed = await detail(taskId)
    expect(
      new Date(renewed.claim?.leaseExpiresAt ?? 0).getTime() - Date.now()
    ).toBeGreaterThan(LEASE_MS - 5_000)
  })

  test("someone who does not hold the task cannot heartbeat it", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    const failure = await rejection(
      heartbeat({ ...scope(), taskId, actor: agentB() })
    )
    expect(failure.code).toBe("NOT_HELD")
    expect(failure.message).toContain("Claude A")
  })
})

describe("expiry", () => {
  test("the sweep sends an expired lease back to A fazer with a history entry", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    await setLease(taskId, -60)
    expect((await detail(taskId)).working).toBe(false)

    const result = await sweepExpiredLeases()
    expect(result.skipped).toBe(false)
    expect(result.released.get(ws.workspaceId)).toEqual([taskId])

    const task = await detail(taskId)
    expect(task.status).toBe("todo")
    expect(task.claim).toBeNull()
    const events = await listEvents(getDb(), {
      organizationId: ws.workspaceId,
      taskId,
    })
    expect(events.items[0]).toMatchObject({
      kind: "lease_expired",
      actorType: "system",
      data: { holder: "Claude A", from: "doing", to: "todo" },
    })

    // The old holder is told what happened and what to do.
    const late = await rejection(
      heartbeat({ ...scope(), taskId, actor: agentA() })
    )
    expect(late.code).toBe("NOT_HELD")
    expect(late.message).toContain("claim_task")
  })

  test("a lease that is alive is left alone", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    const result = await sweepExpiredLeases()
    expect(result.released.get(ws.workspaceId)).toBeUndefined()
    expect((await detail(taskId)).status).toBe("doing")
  })

  test("another agent can claim an expired lease before the sweep runs", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    await setLease(taskId, -1)
    await claimTask({ ...scope(), taskId, actor: agentB() })
    expect((await detail(taskId)).claim?.name).toBe("Claude B")
    expect(await kinds(taskId)).toEqual([
      "claimed",
      "lease_expired",
      "claimed",
      "created",
    ])
  })

  test("only one process sweeps: with the lock held elsewhere it does nothing", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    await setLease(taskId, -60)

    let skippedWhileHeld: boolean | undefined
    await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${SWEEP_LOCK_KEY})`)
      skippedWhileHeld = (await sweepExpiredLeases()).skipped
    })
    expect(skippedWhileHeld).toBe(true)
    expect((await detail(taskId)).status).toBe("doing")

    expect((await sweepExpiredLeases()).skipped).toBe(false)
    expect((await detail(taskId)).status).toBe("todo")
  })
})

describe("finishing", () => {
  test("submitting needs a PR; with one it goes to review and the claim ends", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })

    const noPr = await rejection(
      submitForReview({
        ...scope(),
        taskId,
        actor: agentA(),
        summary: "Pronto",
      })
    )
    expect(noPr.code).toBe("PR_REQUIRED")
    expect(noPr.message).toContain("link_pr")

    const bad = await rejection(
      linkPr({
        ...scope(),
        taskId,
        actor: agentA(),
        url: "https://example.com/pull/1",
      })
    )
    expect(bad.code).toBe("INVALID_PR_URL")

    await linkPr({
      ...scope(),
      taskId,
      actor: agentA(),
      url: "https://github.com/acme/app/pull/7/files",
    })
    await submitForReview({
      ...scope(),
      taskId,
      actor: agentA(),
      summary: "Corrigi o fuso",
    })

    const task = await detail(taskId)
    expect(task.status).toBe("review")
    expect(task.prUrl).toBe("https://github.com/acme/app/pull/7")
    expect(task.claim).toBeNull()
    expect(task.latestEvent).toMatchObject({
      kind: "status",
      body: "Corrigi o fuso",
      actorType: "agent",
      actorName: "Claude A",
    })
    expect(await kinds(taskId)).toEqual([
      "status",
      "pr_linked",
      "claimed",
      "created",
    ])
  })

  test("a PR passed while submitting counts as linking it", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    await submitForReview({
      ...scope(),
      taskId,
      actor: agentA(),
      prUrl: "https://github.com/acme/app/pull/8",
      summary: "Feito",
    })
    expect((await detail(taskId)).prUrl).toBe(
      "https://github.com/acme/app/pull/8"
    )
  })

  test("releasing gives the task back with the reason", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    await releaseTask({
      ...scope(),
      taskId,
      actor: agentA(),
      reason: "Preciso de acesso ao banco",
    })
    const task = await detail(taskId)
    expect(task.status).toBe("todo")
    expect(task.latestEvent).toMatchObject({
      kind: "released",
      body: "Preciso de acesso ao banco",
    })
    const again = await rejection(
      releaseTask({ ...scope(), taskId, actor: agentA(), reason: "x" })
    )
    expect(again.code).toBe("NOT_HELD")
  })

  test("complete works only for approved tasks", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    await linkPr({
      ...scope(),
      taskId,
      actor: agentA(),
      url: "https://github.com/acme/app/pull/9",
    })
    await submitForReview({
      ...scope(),
      taskId,
      actor: agentA(),
      summary: "Ok",
    })

    const early = await rejection(
      completeAsAgent({ ...scope(), taskId, actor: agentA() })
    )
    expect(early.code).toBe("INVALID_STATUS")
    expect(early.message).toContain("approve")

    expect(
      (await ws.call("POST", `/workspaces/tasks/${taskId}/approve`)).status
    ).toBe(200)
    await completeAsAgent({ ...scope(), taskId, actor: agentA() })
    expect((await detail(taskId)).status).toBe("done")
  })

  test("a person's return comment is what the next agent reads", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    await linkPr({
      ...scope(),
      taskId,
      actor: agentA(),
      url: "https://github.com/acme/app/pull/10",
    })
    await submitForReview({
      ...scope(),
      taskId,
      actor: agentA(),
      summary: "Pronto",
    })

    const returned = await ws.call(
      "POST",
      `/workspaces/tasks/${taskId}/return`,
      {
        comment: "O teste de fuso ainda falha",
      }
    )
    expect(returned.status).toBe(200)
    expect((await read<{ task: TaskDetail }>(returned)).task.status).toBe(
      "todo"
    )

    await claimTask({ ...scope(), taskId, actor: agentB() })
    const history = await listEvents(getDb(), {
      organizationId: ws.workspaceId,
      taskId,
    })
    const feedback = history.items.find((event) => event.data?.returned)
    expect(feedback?.body).toBe("O teste de fuso ainda falha")
    expect(feedback?.actorType).toBe("user")
  })
})

/** The audit entries of one task, oldest first: action and who. */
async function auditOf(taskId: string) {
  const rows = await getDb()
    .select({
      action: auditLog.action,
      actorName: auditLog.actorName,
      details: auditLog.details,
    })
    .from(auditLog)
    .where(eq(auditLog.targetId, taskId))
    .orderBy(auditLog.id)
  return rows.filter((row) => row.action !== "task.create")
}

/** Held by agent A, lease already in the past. */
async function lapsed() {
  const taskId = await newTask()
  await claimTask({ ...scope(), taskId, actor: agentA() })
  await setLease(taskId, -5)
  return taskId
}

describe("a lease that ran out before the sweep", () => {
  test("a comment is kept, renews nothing and audits the expiry", async () => {
    const taskId = await lapsed()
    const result = await addComment({
      ...scope(),
      taskId,
      actor: agentA(),
      body: "Ainda aqui",
    })
    expect(result.leaseEnded).toBe(true)
    const task = await detail(taskId)
    expect(task.status).toBe("todo")
    expect(task.claim).toBeNull()
    expect(await kinds(taskId)).toEqual([
      "comment",
      "lease_expired",
      "claimed",
      "created",
    ])
    expect(await auditOf(taskId)).toMatchObject([
      { action: "task.claim", actorName: "Claude A" },
      {
        action: "task.expire",
        actorName: "Sistema",
        details: { holder: "Claude A" },
      },
    ])
  })

  const calls = {
    heartbeat: (taskId: string) =>
      heartbeat({ ...scope(), taskId, actor: agentA() }),
    link: (taskId: string) =>
      linkPr({
        ...scope(),
        taskId,
        actor: agentA(),
        url: "https://github.com/a/b/pull/9",
      }),
  }

  for (const [name, call] of Object.entries(calls)) {
    test(`${name} fails, releases the task and audits the expiry`, async () => {
      const taskId = await lapsed()
      const failure = await rejection(call(taskId))
      expect(failure.code).toBe("NOT_HELD")
      const task = await detail(taskId)
      expect(task.status).toBe("todo")
      expect(task.claim).toBeNull()
      expect(await kinds(taskId)).toEqual([
        "lease_expired",
        "claimed",
        "created",
      ])
      expect(await auditOf(taskId)).toMatchObject([
        { action: "task.claim", actorName: "Claude A" },
        {
          action: "task.expire",
          actorName: "Sistema",
          details: { holder: "Claude A" },
        },
      ])
    })
  }

  test("the same key claiming again starts a new claim", async () => {
    const taskId = await lapsed()
    const claim = await claimTask({ ...scope(), taskId, actor: agentA() })
    expect(claim.renewed).toBe(false)
    expect((await auditOf(taskId)).map((row) => row.action)).toEqual([
      "task.claim",
      "task.expire",
      "task.claim",
    ])
    expect(await kinds(taskId)).toEqual([
      "claimed",
      "lease_expired",
      "claimed",
      "created",
    ])
  })

  test("another key taking it over records the previous holder's expiry", async () => {
    const taskId = await lapsed()
    await claimTask({ ...scope(), taskId, actor: agentB() })
    expect(await auditOf(taskId)).toMatchObject([
      { action: "task.claim", actorName: "Claude A" },
      { action: "task.expire", details: { holder: "Claude A" } },
      { action: "task.claim", actorName: "Claude B" },
    ])
  })

  test("a live lease still renews", async () => {
    const taskId = await newTask()
    await claimTask({ ...scope(), taskId, actor: agentA() })
    await heartbeat({ ...scope(), taskId, actor: agentA() })
    expect((await detail(taskId)).status).toBe("doing")
  })

  test("the sweep audits the holder's name", async () => {
    const taskId = await lapsed()
    await sweepExpiredLeases()
    expect((await auditOf(taskId)).at(-1)).toMatchObject({
      action: "task.expire",
      details: { holder: "Claude A" },
    })
  })
})
