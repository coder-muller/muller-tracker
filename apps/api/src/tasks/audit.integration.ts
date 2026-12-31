/* oxlint-disable eslint/no-await-in-loop -- the steps of a task's life run in order on purpose */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { eq } from "drizzle-orm"

import { app } from "../app"
import { getDb } from "../db"
import { members, tasks } from "../db/schema"
import { buildImageUrl } from "../images/policy"
import type { WireAuditEntry } from "../audit/shared"
import {
  createTestWorkspace,
  read,
  type TestWorkspace,
} from "./integration-support"
import { taskImageStore, removeTaskImage } from "./images"
import type { AgentAvatar, CreatedAgentKey, TaskRow } from "./shared"
import { sweepExpiredLeases } from "./sweep"

/**
 * What the audit log keeps of a task's life, whoever drove it: the person
 * through the routes, an agent through MCP. Heartbeats and comments stay in
 * the task's history only.
 */
let ws: TestWorkspace
/** Another workspace, to see that its log and agents stay apart. */
let rival: TestWorkspace
/** A member who holds no permission at all. */
let limited: TestWorkspace
let agent: CreatedAgentKey
let projectId = ""
let nextId = 1
const LOOK: AgentAvatar = { palette: "oceano", icon: "terminal" }

beforeAll(async () => {
  ws = await createTestWorkspace("taskaudit")
  rival = await createTestWorkspace("auditrival")
  limited = await createTestWorkspace("auditlimited")
  await getDb()
    .update(members)
    .set({ role: "member" })
    .where(eq(members.userId, limited.userId))
  const project = await ws.call("POST", "/workspaces/projects", {
    name: "Auditoria",
    key: "AUD",
  })
  projectId = (await read<{ project: { id: string } }>(project)).project.id
  agent = (
    await read<{ key: CreatedAgentKey }>(
      await ws.call("POST", "/workspaces/agents/keys", {
        name: "Claude Code",
        avatar: LOOK,
      })
    )
  ).key
})
afterAll(async () => {
  await ws.cleanup()
  await rival.cleanup()
  await limited.cleanup()
})

async function tool(name: string, args: Record<string, unknown>) {
  const res = await app.request("/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${agent.key}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextId++,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  })
  const reply = await read<{
    result?: { isError?: boolean; content?: { text?: string }[] }
    error?: { message?: string }
  }>(res)
  // A JSON-RPC error is as much a failure as a tool that reports one.
  expect(reply.error).toBeUndefined()
  expect(reply.result?.isError).not.toBe(true)
}

async function person(
  method: string,
  path: string,
  body?: unknown
): Promise<Response> {
  const res = await ws.call(method, `/workspaces/tasks${path}`, body)
  expect(res.status).toBeLessThan(300)
  return res
}

async function newTask(title: string) {
  const res = await person("POST", "", { projectId, title })
  return (await read<{ task: TaskRow; code: string }>(res)).code
}

const log = async (query = "") =>
  (
    await read<{ entries: WireAuditEntry[] }>(
      await ws.call("GET", `/workspaces/audit?domain=task${query}`)
    )
  ).entries

/** The entries about one task, newest first (the code is matched exactly). */
const aboutTask = (entries: WireAuditEntry[], code: string) =>
  entries.filter((entry) => entry.details.note === code)

const actionsOf = (entries: WireAuditEntry[]) =>
  entries.map((entry) => entry.action).toReversed()

describe("a person's task actions", () => {
  test("create, edit and delete are audited with the person", async () => {
    const code = await newTask("Primeira")
    await person("PATCH", `/${code}`, { title: "Renomeada", priority: "high" })
    // Nothing changed: nothing recorded.
    await person("PATCH", `/${code}`, { title: "Renomeada" })
    await person("DELETE", `/${code}`)

    const entries = await log()
    expect(actionsOf(entries)).toEqual([
      "task.create",
      "task.update",
      "task.delete",
    ])
    const [deleted, updated, created] = entries
    expect(created?.actor).toMatchObject({
      id: ws.userId,
      name: ws.userName,
    })
    expect(created?.actor?.agent).toBeUndefined()
    expect(created?.target?.label).toBe(`${code} Primeira`)
    expect(updated?.details.changes).toEqual([
      { field: "title", from: "Primeira", to: "Renomeada" },
      { field: "priority", from: "none", to: "high" },
    ])
    expect(updated?.target?.label).toBe(`${code} Renomeada`)
    expect(updated?.risk).toBe("low")
    expect(deleted?.risk).toBe("high")
  })

  test("approve and return carry the status they moved", async () => {
    const code = await newTask("Para revisar")
    await tool("claim_task", { task: code })
    await tool("link_pr", { task: code, url: "https://github.com/a/b/pull/1" })
    await tool("submit_for_review", { task: code, summary: "Pronto" })
    await person("POST", `/${code}/return`, { comment: "Falta o teste" })
    await tool("claim_task", { task: code })
    await tool("submit_for_review", { task: code, summary: "De novo" })
    await person("POST", `/${code}/approve`)

    const mine = aboutTask(await log(), code)
    const approved = mine[0]
    const returned = mine.find((entry) => entry.action === "task.return")
    expect(approved?.action).toBe("task.approve")
    expect(approved?.risk).toBe("medium")
    expect(approved?.actor?.id).toBe(ws.userId)
    expect(approved?.details.changes).toEqual([
      { field: "status", from: "review", to: "approved" },
    ])
    expect(returned?.risk).toBe("medium")
    expect(returned?.details.changes).toEqual([
      { field: "status", from: "review", to: "todo" },
    ])
  })
})

describe("an agent's task actions", () => {
  test("are attributed to the agent, with its look, not to its owner", async () => {
    const code = await newTask("Do agente")
    await tool("claim_task", { task: code })
    // A renewed claim, a heartbeat with a note and a comment are not audited.
    await tool("claim_task", { task: code })
    await tool("heartbeat", { task: code, note: "Trabalhando" })
    await tool("comment", { task: code, body: "Uma dúvida" })
    await tool("link_pr", { task: code, url: "https://github.com/a/b/pull/2" })
    await tool("release_task", { task: code, reason: "Sem tempo" })

    const mine = aboutTask(await log(), code)
    expect(actionsOf(mine)).toEqual([
      "task.create",
      "task.claim",
      "task.pr",
      "task.release",
    ])
    const [release, pr, claim] = mine
    for (const entry of [release, pr, claim]) {
      expect(entry?.actor).toEqual({
        id: null,
        name: "Claude Code",
        image: null,
        agent: { keyId: agent.id, avatar: LOOK },
      })
    }
    expect(claim?.details.changes).toEqual([
      { field: "status", from: "todo", to: "doing" },
    ])
    expect(pr?.details.changes).toEqual([
      { field: "pr", from: null, to: "https://github.com/a/b/pull/2" },
    ])
  })

  test("a task an agent creates and completes", async () => {
    await tool("create_task", { project: "AUD", title: "Feita por agente" })
    const code = (await log())[0]?.details.note ?? ""
    expect(code).toMatch(/^AUD-\d+$/)
    await tool("claim_task", { task: code })
    await tool("link_pr", { task: code, url: "https://github.com/a/b/pull/3" })
    await tool("submit_for_review", { task: code, summary: "Pronto" })
    await person("POST", `/${code}/approve`)
    await tool("complete_task", { task: code })

    const mine = aboutTask(await log(), code)
    expect(actionsOf(mine)).toEqual([
      "task.create",
      "task.claim",
      "task.pr",
      "task.submit",
      "task.approve",
      "task.complete",
    ])
    expect(mine[0]).toMatchObject({
      action: "task.complete",
      actor: { id: null, agent: { keyId: agent.id } },
      details: { changes: [{ field: "status", from: "approved", to: "done" }] },
    })
    expect(mine.at(-1)?.actor?.agent?.keyId).toBe(agent.id)
  })

  test("the log filters by agent and lists the agents that acted", async () => {
    const byAgent = await log(`&agentId=${agent.id}`)
    expect(byAgent.length).toBeGreaterThan(0)
    expect(
      byAgent.every((entry) => entry.actor?.agent?.keyId === agent.id)
    ).toBe(true)
    const byPerson = await log(`&actorId=${ws.userId}`)
    expect(byPerson.length).toBeGreaterThan(0)
    expect(byPerson.every((entry) => entry.actor?.id === ws.userId)).toBe(true)

    const agents = await read<{
      agents: { keyId: string; name: string; avatar: AgentAvatar | null }[]
    }>(await ws.call("GET", "/workspaces/audit/agents"))
    expect(agents.agents).toEqual([
      { keyId: agent.id, name: "Claude Code", avatar: LOOK },
    ])
  })
})

/** A task an agent took to "review", so a person can decide on it. */
async function inReview(title: string) {
  const code = await newTask(title)
  await tool("claim_task", { task: code })
  await tool("link_pr", { task: code, url: "https://github.com/a/b/pull/4" })
  await tool("submit_for_review", { task: code, summary: "Pronto" })
  return code
}

describe("other ways a task changes", () => {
  test("a status patch to approved or done is the same decision as its button", async () => {
    const code = await inReview("Pelo seletor")
    await person("PATCH", `/${code}`, { status: "approved" })
    await person("PATCH", `/${code}`, { status: "done" })
    const [complete, approve] = aboutTask(await log(), code)
    expect(approve).toMatchObject({ action: "task.approve", risk: "medium" })
    expect(complete?.action).toBe("task.complete")
    expect(approve?.details.changes).toEqual([
      { field: "status", from: "review", to: "approved" },
    ])
  })

  test("any other status patch is a move", async () => {
    const code = await newTask("Movida")
    await person("PATCH", `/${code}`, { status: "doing" })
    expect(aboutTask(await log(), code)[0]).toMatchObject({
      action: "task.move",
      risk: "low",
    })
  })

  test("a pasted pull request is audited as task.pr", async () => {
    const code = await newTask("Com PR")
    await person("PATCH", `/${code}`, {
      prUrl: "https://github.com/a/b/pull/5",
    })
    expect(aboutTask(await log(), code)[0]).toMatchObject({
      action: "task.pr",
      details: {
        changes: [
          { field: "pr", from: null, to: "https://github.com/a/b/pull/5" },
        ],
      },
    })
  })

  test("adding and removing a print are audited", async () => {
    const code = await newTask("Com print")
    const taskId = (
      await read<{ task: { id: string } }>(await person("GET", `/${code}`))
    ).task.id
    const actor = {
      type: "user",
      userId: ws.userId,
      name: ws.userName,
    } as const
    const store = taskImageStore(
      { organizationId: ws.workspaceId, taskId, actor },
      () => {}
    )
    await store.write(
      buildImageUrl({
        slot: "task",
        ownerId: ws.workspaceId,
        objectId: crypto.randomUUID(),
        extension: "png",
      }),
      async () => {},
      { width: 10, height: 10, bytes: 100 }
    )
    const detail = await read<{ task: { images: { id: string }[] } }>(
      await person("GET", `/${code}`)
    )
    const imageId = detail.task.images[0]?.id ?? ""
    await removeTaskImage({
      organizationId: ws.workspaceId,
      taskId,
      actor,
      imageId,
    })
    const [removed, added] = aboutTask(await log(), code)
    expect(added).toMatchObject({
      action: "task.image_add",
      details: { count: 1 },
    })
    expect(removed?.action).toBe("task.image_remove")
  })

  test("an expired lease is audited as the system's, naming the holder", async () => {
    const code = await newTask("Esquecida")
    await tool("claim_task", { task: code })
    await getDb()
      .update(tasks)
      .set({ leaseExpiresAt: new Date(Date.now() - 60_000) })
      .where(
        eq(
          tasks.id,
          (
            await read<{ task: { id: string } }>(
              await person("GET", `/${code}`)
            )
          ).task.id
        )
      )
    await sweepExpiredLeases()
    expect(aboutTask(await log(), code)[0]).toMatchObject({
      action: "task.expire",
      actor: { id: null, name: "Sistema" },
      details: { holder: "Claude Code" },
    })
  })
})

describe("GET /audit/agents", () => {
  test("needs the permission to read the audit log", async () => {
    const res = await limited.call("GET", "/workspaces/audit/agents")
    expect(res.status).toBe(403)
  })

  test("never lists another workspace's agents", async () => {
    const res = await rival.call("GET", "/workspaces/audit/agents")
    expect(res.status).toBe(200)
    expect((await read<{ agents: unknown[] }>(res)).agents).toEqual([])
  })

  test("most recently active agents come first", async () => {
    await ws.call("POST", "/workspaces/agents/keys", { name: "Sem ação" })
    const { agents } = await read<{ agents: { keyId: string }[] }>(
      await ws.call("GET", "/workspaces/audit/agents")
    )
    expect(agents[0]?.keyId).toBe(agent.id)
  })
})
