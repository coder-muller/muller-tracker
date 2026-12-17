/* oxlint-disable eslint/no-await-in-loop -- prints are added one after the other on purpose */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { eq } from "drizzle-orm"

import { getDb } from "../db"
import { taskEvents } from "../db/schema"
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
let projectId = ""
let actor: Actor

beforeAll(async () => {
  ws = await createTestWorkspace("images")
  actor = { type: "user", userId: ws.userId, name: ws.userName }
  const project = await ws.call("POST", "/workspaces/projects", {
    name: "Prints",
    key: "PRT",
  })
  projectId = (await read<{ project: { id: string } }>(project)).project.id
})
afterAll(async () => {
  await ws.cleanup()
})

async function newTask() {
  const res = await ws.call("POST", "/workspaces/tasks", {
    projectId,
    title: "Com print",
  })
  return (await read<{ task: TaskRow }>(res)).task.id
}

/** What finalizing an upload does to the database, without the object storage. */
async function attach(taskId: string, creation: boolean) {
  const store = taskImageStore(
    { organizationId: ws.workspaceId, taskId, actor, creation },
    () => {}
  )
  const url = buildImageUrl({
    slot: "task",
    ownerId: ws.workspaceId,
    objectId: crypto.randomUUID(),
    extension: "png",
  })
  await store.write(url, { width: 10, height: 10, bytes: 100 })
}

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
    await store.write(url, { width: 10, height: 10, bytes: 100 })
    expect((await eventsOf(id)).map((event) => event.kind)).toEqual([
      "created",
      "image_added",
    ])
  })
})
