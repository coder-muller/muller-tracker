/* oxlint-disable eslint/no-await-in-loop -- the steps of a task's life run in order on purpose */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { app } from "../app"
import type { WireAuditEntry } from "../audit/shared"
import {
  createTestWorkspace,
  read,
  type TestWorkspace,
} from "./integration-support"
import type { AgentAvatar, CreatedAgentKey, TaskRow } from "./shared"

/**
 * What the audit log keeps of a task's life, whoever drove it: the person
 * through the routes, an agent through MCP. Heartbeats and comments stay in
 * the task's history only.
 */
let ws: TestWorkspace
let agent: CreatedAgentKey
let projectId = ""
let nextId = 1
const LOOK: AgentAvatar = { palette: "oceano", icon: "terminal" }

beforeAll(async () => {
  ws = await createTestWorkspace("taskaudit")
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
  const reply = await read<{ result?: { isError?: boolean } }>(res)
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

    const mine = (await log()).filter((entry) =>
      entry.target?.label.startsWith(code)
    )
    const approved = mine[0]
    const returned = mine.find((entry) => entry.action === "task.return")
    expect(approved?.action).toBe("task.approve")
    expect(approved?.risk).toBe("medium")
    expect(approved?.actor?.id).toBe(ws.userId)
    expect(approved?.details.changes).toEqual([
      { field: "status", from: "review", to: "approved" },
    ])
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

    const mine = (await log()).filter((entry) =>
      entry.target?.label.startsWith(code)
    )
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
    const entries = await log()
    expect(entries[0]).toMatchObject({
      action: "task.create",
      actor: { id: null, agent: { keyId: agent.id } },
    })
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
