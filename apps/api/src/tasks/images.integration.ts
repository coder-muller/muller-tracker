/* oxlint-disable eslint/no-await-in-loop -- prints are added one after the other on purpose */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { eq } from "drizzle-orm"

import { getDb } from "../db"
import { auditLog, taskEvents } from "../db/schema"
import { buildImageUrl } from "../images/policy"
import type { Actor } from "./actor"
import { taskImageStore } from "./images"
import {
  createTestWorkspace,
  read,
  type TestWorkspace,
} from "./integration-support"
import type { TaskRow } from "./shared"

/**
 * The history a task keeps for its prints: the ones sent with its creation are
 * part of the "created" entry, the ones added later get their own.
 */
let ws: TestWorkspace
let other: TestWorkspace
let projectId = ""
let actor: Actor

beforeAll(async () => {
  ws = await createTestWorkspace("images")
  other = await createTestWorkspace("imagesother")
  actor = { type: "user", userId: ws.userId, name: ws.userName }
  const project = await ws.call("POST", "/workspaces/projects", {
    name: "Prints",
    key: "PRT",
  })
  projectId = (await read<{ project: { id: string } }>(project)).project.id
})
afterAll(async () => {
  await ws.cleanup()
  await other.cleanup()
})

async function newTask() {
  const res = await ws.call("POST", "/workspaces/tasks", {
    projectId,
    title: "Com print",
  })
  return (await read<{ task: TaskRow }>(res)).task.id
}

/** What finalizing an upload does to the database, without the object storage. */
async function attach(taskId: string, creation: boolean, by: Actor = actor) {
  const store = taskImageStore(
    { organizationId: ws.workspaceId, taskId, actor: by, creation },
    () => {}
  )
  const url = buildImageUrl({
    slot: "task",
    ownerId: ws.workspaceId,
    objectId: crypto.randomUUID(),
    extension: "png",
  })
  await store.write(url, async () => {}, {
    width: 10,
    height: 10,
    bytes: 100,
  })
}

const imageAudits = async (taskId: string) =>
  (
    await getDb()
      .select({ action: auditLog.action, details: auditLog.details })
      .from(auditLog)
      .where(eq(auditLog.targetId, taskId))
  ).filter((row) => row.action === "task.image_add")

const eventsOf = async (taskId: string) =>
  (
    await getDb()
      .select({ kind: taskEvents.kind, data: taskEvents.data })
      .from(taskEvents)
      .where(eq(taskEvents.taskId, taskId))
  ).toSorted((a, b) => a.kind.localeCompare(b.kind))

describe("prints sent with a new task", () => {
  test("count in the created entry and write no entry of their own", async () => {
    const id = await newTask()
    await attach(id, true)
    await attach(id, true)
    expect(await eventsOf(id)).toEqual([
      { kind: "created", data: { count: 2 } },
    ])
  })

  test("a print added later keeps its own entry", async () => {
    const id = await newTask()
    await attach(id, true)
    await attach(id, false)
    expect(await eventsOf(id)).toEqual([
      { kind: "created", data: { count: 1 } },
      { kind: "image_added", data: { count: 2 } },
    ])
  })

  test("a task made without the flag still writes image_added", async () => {
    const id = await newTask()
    await attach(id, false)
    expect((await eventsOf(id)).map((event) => event.kind)).toEqual([
      "created",
      "image_added",
    ])
  })

  test("only a person's own print is folded into the creation", async () => {
    const id = await newTask()
    const store = taskImageStore(
      {
        organizationId: ws.workspaceId,
        taskId: id,
        actor: { type: "system", name: "Sistema" },
        creation: true,
      },
      () => {}
    )
    const url = buildImageUrl({
      slot: "task",
      ownerId: ws.workspaceId,
      objectId: crypto.randomUUID(),
      extension: "png",
    })
    await store.write(url, async () => {}, {
      width: 10,
      height: 10,
      bytes: 100,
    })
    expect((await eventsOf(id)).map((event) => event.kind)).toEqual([
      "created",
      "image_added",
    ])
  })
})

describe("when a print folds into the creation", () => {
  test("a parallel batch counts every print and audits each one", async () => {
    const id = await newTask()
    await Promise.all(Array.from({ length: 5 }, () => attach(id, true)))
    expect(await eventsOf(id)).toEqual([
      { kind: "created", data: { count: 5 } },
    ])
    const audits = await imageAudits(id)
    expect(audits).toHaveLength(5)
    expect(audits.every((row) => row.details.count === 1)).toBe(true)
  })

  test("a folded print is still audited, and so is a late one", async () => {
    const id = await newTask()
    await attach(id, true)
    expect(await imageAudits(id)).toHaveLength(1)
    await attach(id, false)
    expect(await imageAudits(id)).toHaveLength(2)
  })

  test("another person's print is not folded into my creation", async () => {
    const id = await newTask()
    await attach(id, true, {
      type: "user",
      userId: other.userId,
      name: other.userName,
    })
    expect((await eventsOf(id)).map((event) => event.kind)).toEqual([
      "created",
      "image_added",
    ])
  })

  test("an agent's print is not folded", async () => {
    const id = await newTask()
    await attach(id, true, {
      type: "agent",
      keyId: "key-x",
      userId: ws.userId,
      name: "Agente",
      avatar: { palette: "oceano", icon: "terminal" },
      client: null,
    })
    expect((await eventsOf(id)).map((event) => event.kind)).toEqual([
      "created",
      "image_added",
    ])
  })

  test("a print after another event is not folded, however soon", async () => {
    const id = await newTask()
    await ws.call("POST", `/workspaces/tasks/${id}/comments`, { body: "Oi" })
    await attach(id, true)
    expect((await eventsOf(id)).map((event) => event.kind)).toEqual([
      "comment",
      "created",
      "image_added",
    ])
  })
})
