import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { app } from "../app"
import type { CreatedAgentKey } from "../tasks/shared"
import {
  createTestWorkspace,
  read,
  type TestWorkspace,
} from "../tasks/integration-support"
import type {
  AgentAvatar,
  TaskDetail,
  TaskEventsPage,
  TaskListPage,
  TaskRow,
  WireAgentKey,
} from "../tasks/shared"
import { TOOL_DESCRIPTIONS } from "./instructions"

/**
 * The MCP server end to end: a real workspace, a real agent key, and JSON-RPC
 * over the same route Claude Code or Codex would call.
 */
type Rpc = {
  result?: {
    content?: { type: string; text?: string; data?: string }[]
    isError?: boolean
    tools?: { name: string; description: string; inputSchema: unknown }[]
    serverInfo?: { name: string }
    instructions?: string
    protocolVersion?: string
  }
  error?: { code: number; message: string }
}

let ws: TestWorkspace
let agent: CreatedAgentKey
let other: CreatedAgentKey
let projectId = ""
let nextId = 1

/** What the person picked for the first key; the second one keeps the default. */
const AGENT_LOOK: AgentAvatar = { palette: "oceano", icon: "terminal" }
const keysOf = async () =>
  (
    await read<{ keys: WireAgentKey[] }>(
      await ws.call("GET", "/workspaces/agents/keys")
    )
  ).keys

beforeAll(async () => {
  ws = await createTestWorkspace("mcp")
  const project = await ws.call("POST", "/workspaces/projects", {
    name: "Agentes",
    key: "AGT",
  })
  projectId = (await read<{ project: { id: string } }>(project)).project.id
  const make = async (name: string, avatar?: AgentAvatar) =>
    (
      await read<{ key: CreatedAgentKey }>(
        await ws.call("POST", "/workspaces/agents/keys", { name, avatar })
      )
    ).key
  agent = await make("Claude Code no Mac", AGENT_LOOK)
  other = await make("Codex no servidor")
})
afterAll(async () => {
  await ws.cleanup()
})

async function post(
  body: unknown,
  headers: Record<string, string> = {},
  method = "POST"
) {
  return Promise.resolve(
    app.request("/api/mcp", {
      method,
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers,
      },
      body: method === "POST" ? JSON.stringify(body) : undefined,
    })
  )
}

async function rpc(
  key: string,
  method: string,
  params?: Record<string, unknown>
) {
  const res = await post(
    { jsonrpc: "2.0", id: nextId++, method, params },
    { authorization: `Bearer ${key}` }
  )
  expect(res.status).toBe(200)
  return read<Rpc>(res)
}

async function tool(key: string, name: string, args: Record<string, unknown>) {
  const reply = await rpc(key, "tools/call", { name, arguments: args })
  const result = reply.result
  return {
    reply,
    isError: result?.isError === true,
    text: result?.content?.find((part) => part.type === "text")?.text ?? "",
    images: result?.content?.filter((part) => part.type === "image") ?? [],
  }
}

async function newTask(title: string, description?: string) {
  const res = await ws.call("POST", "/workspaces/tasks", {
    projectId,
    title,
    description,
  })
  return (await read<{ task: TaskRow; code: string }>(res)).code
}

const detail = async (code: string) =>
  (
    await read<{ task: TaskDetail }>(
      await ws.call("GET", `/workspaces/tasks/${code}`)
    )
  ).task

describe("connecting", () => {
  test("initialize tells the agent the whole flow", async () => {
    const reply = await rpc(agent.key, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "claude-code", version: "2.1.0" },
    })
    expect(reply.result?.serverInfo?.name).toBe("muller-tracker")
    const instructions = reply.result?.instructions ?? ""
    expect(instructions).toContain("30-MINUTE LEASE")
    expect(instructions).toContain("every ~10 minutes")
    expect(instructions).toContain("complete_task")
  })

  test("remembers which program connected, as it said on initialize", async () => {
    const before = (await keysOf()).find((key) => key.id === agent.id)
    expect(before?.lastClient).toMatchObject({
      name: "claude-code",
      version: "2.1.0",
    })
    expect(before?.lastClient?.seenAt).toBeString()
    // The key's look is the one the person picked, the other's is derived.
    expect(before?.avatar).toEqual(AGENT_LOOK)
    expect((await keysOf()).find((key) => key.id === other.id)).toMatchObject({
      avatar: { icon: "initials" },
      lastClient: null,
    })

    await rpc(other.key, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "codex-cli", version: "0.4.0\u0000" },
    })
    expect(
      (await keysOf()).find((key) => key.id === other.id)?.lastClient
    ).toMatchObject({
      name: "codex-cli",
      version: "0.4.0",
    })

    // The same program again within a minute is not written again.
    const seenAt = (await keysOf()).find((key) => key.id === agent.id)
      ?.lastClient?.seenAt
    await rpc(agent.key, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "claude-code", version: "2.1.0" },
    })
    expect(
      (await keysOf()).find((key) => key.id === agent.id)?.lastClient?.seenAt
    ).toBe(seenAt)
  })

  test("lists every tool of the contract, each with a manual", async () => {
    const reply = await rpc(agent.key, "tools/list")
    const tools = reply.result?.tools ?? []
    expect(tools.map((entry) => entry.name).toSorted()).toEqual(
      [
        "claim_task",
        "comment",
        "complete_task",
        "create_task",
        "get_task",
        "heartbeat",
        "link_pr",
        "list_projects",
        "list_tasks",
        "release_task",
        "submit_for_review",
      ].toSorted()
    )
    for (const entry of tools) {
      expect(entry.description.length).toBeGreaterThan(80)
      expect(entry.inputSchema).toBeObject()
    }
    const byName = new Map(
      tools.map((entry) => [entry.name, entry.description])
    )
    expect(byName.get("claim_task")).toBe(TOOL_DESCRIPTIONS.claim_task)
    expect(byName.get("claim_task")).toContain("30-MINUTE LEASE")
    expect(byName.get("heartbeat")).toContain("~10 minutes")
    expect(byName.get("complete_task")).toContain("merged")
  })

  test("refuses calls without a valid key", async () => {
    const none = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" })
    expect(none.status).toBe(401)
    expect(none.headers.get("www-authenticate")).toContain("Bearer")
    const wrong = await post(
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      { authorization: "Bearer mtk_not-a-key" }
    )
    expect(wrong.status).toBe(401)
    const get = await post(
      undefined,
      { authorization: `Bearer ${agent.key}` },
      "GET"
    )
    expect(get.status).toBe(405)
  })

  test("accepts a client that only asks for json", async () => {
    const res = await post(
      { jsonrpc: "2.0", id: 99, method: "tools/list" },
      { authorization: `Bearer ${agent.key}`, accept: "application/json" }
    )
    expect(res.status).toBe(200)
  })
})

describe("working a task", () => {
  test("lists, reads, claims and finishes a task as an agent", async () => {
    const code = await newTask("Corrigir o fuso", "O relógio mostra UTC.")

    const projects = await tool(agent.key, "list_projects", {})
    expect(projects.text).toContain("AGT · Agentes")

    const listed = await tool(agent.key, "list_tasks", { project: "AGT" })
    expect(listed.text).toContain(`${code} · A fazer (todo)`)
    expect(listed.text).toContain("Corrigir o fuso")

    const read1 = await tool(agent.key, "get_task", {
      task: code.toLowerCase(),
    })
    expect(read1.isError).toBe(false)
    expect(read1.text).toContain(`# ${code} — Corrigir o fuso`)
    expect(read1.text).toContain("O relógio mostra UTC.")
    expect(read1.text).toContain("Claimed by: nobody")

    const claimed = await tool(agent.key, "claim_task", { task: code })
    expect(claimed.isError).toBe(false)
    expect(claimed.text).toContain(`Claimed ${code}`)
    expect(claimed.text).toContain("30 minutes")
    expect(claimed.text).toContain("every ~10 minutes")

    const held = await detail(code)
    expect(held.status).toBe("doing")
    expect(held.claim?.name).toBe("Claude Code no Mac")
    expect(held.working).toBe(true)
    // Wherever the agent shows, its look and program come with it.
    expect(held.claim?.avatar).toEqual(AGENT_LOOK)
    expect(held.claim?.client).toEqual({
      name: "claude-code",
      version: "2.1.0",
    })
    expect(held.claimedByAvatar).toEqual(AGENT_LOOK)
    expect(held.latestEvent).toMatchObject({
      kind: "claimed",
      actorAvatar: AGENT_LOOK,
      actorClient: { name: "claude-code", version: "2.1.0" },
    })
    const row = (
      await read<TaskListPage>(
        await ws.call(
          "GET",
          `/workspaces/tasks?project=${projectId}&status=doing`
        )
      )
    ).items.find((item) => item.id === held.id)
    expect(row).toMatchObject({
      claimedByName: "Claude Code no Mac",
      claimedByAvatar: AGENT_LOOK,
    })

    // A second agent is turned away and told what to do.
    const second = await tool(other.key, "claim_task", { task: code })
    expect(second.isError).toBe(true)
    expect(second.text).toContain("Claude Code no Mac")
    expect(second.text).toContain("list_tasks")
    const takeover = await tool(other.key, "heartbeat", { task: code })
    expect(takeover.isError).toBe(true)

    const beat = await tool(agent.key, "heartbeat", {
      task: code,
      note: "Reproduzi o erro",
    })
    expect(beat.text).toContain("renewed")

    const noPr = await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Pronto",
    })
    expect(noPr.isError).toBe(true)
    expect(noPr.text).toContain("link_pr")

    const badPr = await tool(agent.key, "link_pr", {
      task: code,
      url: "https://example.com/x",
    })
    expect(badPr.isError).toBe(true)
    expect(badPr.text).toContain("https://github.com/OWNER/REPO/pull/123")

    const talk = await tool(agent.key, "comment", {
      task: code,
      body: "Usei `Intl.DateTimeFormat`.",
    })
    expect(talk.isError).toBe(false)
    const linked = await tool(agent.key, "link_pr", {
      task: code,
      url: "https://github.com/acme/app/pull/21",
    })
    expect(linked.isError).toBe(false)
    const submitted = await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Corrigi o fuso e adicionei testes.",
    })
    expect(submitted.isError).toBe(false)
    expect(submitted.text).toContain("Para revisar")

    const review = await detail(code)
    expect(review.status).toBe("review")
    expect(review.claim).toBeNull()
    expect(review.prUrl).toBe("https://github.com/acme/app/pull/21")

    // The history names the agent by its key.
    const history = await read<TaskEventsPage>(
      await ws.call("GET", `/workspaces/tasks/${code}/events`)
    )
    const byAgent = history.items.filter((event) => event.actorType === "agent")
    expect(byAgent.length).toBeGreaterThanOrEqual(5)
    expect(new Set(byAgent.map((event) => event.actorName))).toEqual(
      new Set(["Claude Code no Mac"])
    )
  })

  test("a returned task reaches the next agent with its comment on top", async () => {
    const code = await newTask("Devolvida")
    await tool(agent.key, "claim_task", { task: code })
    await tool(agent.key, "submit_for_review", {
      task: code,
      prUrl: "https://github.com/acme/app/pull/22",
      summary: "Feito",
    })
    const returned = await ws.call("POST", `/workspaces/tasks/${code}/return`, {
      comment: "Falta tratar o horário de verão.",
    })
    expect(returned.status).toBe(200)

    const reread = await tool(other.key, "get_task", { task: code })
    expect(reread.text).toContain("## REVIEW FEEDBACK")
    expect(reread.text).toContain("Falta tratar o horário de verão.")
    expect(reread.text.indexOf("REVIEW FEEDBACK")).toBeLessThan(
      reread.text.indexOf("## Description")
    )
    expect(reread.text).toContain("History (last")

    const again = await tool(other.key, "claim_task", { task: code })
    expect(again.isError).toBe(false)
    expect((await detail(code)).claim?.name).toBe("Codex no servidor")
  })

  test("complete_task closes only approved tasks", async () => {
    const code = await newTask("Para concluir")
    await tool(agent.key, "claim_task", { task: code })
    await tool(agent.key, "submit_for_review", {
      task: code,
      prUrl: "https://github.com/acme/app/pull/23",
      summary: "Pronto",
    })
    const early = await tool(agent.key, "complete_task", { task: code })
    expect(early.isError).toBe(true)
    expect(early.text).toContain("approve")

    await ws.call("POST", `/workspaces/tasks/${code}/approve`)
    const done = await tool(agent.key, "complete_task", { task: code })
    expect(done.isError).toBe(false)
    expect((await detail(code)).status).toBe("done")
  })

  test("release gives a task back", async () => {
    const code = await newTask("Largada")
    await tool(agent.key, "claim_task", { task: code })
    const out = await tool(agent.key, "release_task", {
      task: code,
      reason: "Preciso de uma chave de API",
    })
    expect(out.isError).toBe(false)
    expect((await detail(code)).status).toBe("todo")
  })

  test("an agent creates a task and it shows as made by the agent", async () => {
    const created = await tool(agent.key, "create_task", {
      project: "agt",
      title: "Follow-up: cobrir o horário de verão",
      description: "Achei ao corrigir o fuso.",
      priority: "low",
    })
    expect(created.isError).toBe(false)
    const code = /AGT-\d+/.exec(created.text)?.[0] ?? ""
    expect(code).not.toBe("")
    const task = await detail(code)
    expect(task.createdBy).toEqual({
      name: "Claude Code no Mac",
      agent: true,
      avatar: AGENT_LOOK,
    })
    expect(task.priority).toBe("low")
    expect(task.status).toBe("todo")

    const page = await read<TaskListPage>(
      await ws.call("GET", `/workspaces/tasks?project=${projectId}&status=todo`)
    )
    expect(page.items.some((row) => row.id === task.id)).toBe(true)
  })

  test("errors tell the agent what to do next", async () => {
    const missing = await tool(agent.key, "get_task", { task: "AGT-9999" })
    expect(missing.isError).toBe(true)
    expect(missing.text).toContain("list_tasks")
    const noProject = await tool(agent.key, "create_task", {
      project: "ZZZ",
      title: "x",
    })
    expect(noProject.isError).toBe(true)
    expect(noProject.text).toContain("list_projects")
  })

  test("bad arguments are rejected with the field that is wrong", async () => {
    const reply = await rpc(agent.key, "tools/call", {
      name: "claim_task",
      arguments: {},
    })
    const message =
      reply.error?.message ?? reply.result?.content?.[0]?.text ?? ""
    expect(reply.error !== undefined || reply.result?.isError === true).toBe(
      true
    )
    expect(message).toContain("task")
  })
})

describe("an agent's appearance", () => {
  test("renaming and re-dressing a key is audited, and old history keeps what it was written with", async () => {
    const code = await newTask("Antes e depois")
    await tool(other.key, "claim_task", { task: code })
    const claimEvent = (await detail(code)).latestEvent
    expect(claimEvent).toMatchObject({
      actorName: "Codex no servidor",
      actorAvatar: { icon: "initials" },
      actorClient: { name: "codex-cli", version: "0.4.0" },
    })

    const patch = await ws.call(
      "PATCH",
      `/workspaces/agents/keys/${other.id}`,
      {
        name: "Codex da cozinha",
        avatar: { palette: "brasa", icon: "cpu" },
      }
    )
    expect(patch.status).toBe(200)
    const changed = (await read<{ key: WireAgentKey }>(patch)).key
    expect(changed).toMatchObject({
      name: "Codex da cozinha",
      avatar: { palette: "brasa", icon: "cpu" },
      lastClient: { name: "codex-cli" },
    })

    // The next signal makes the live claim wear the new look; the entry written before does not change.
    await tool(other.key, "heartbeat", { task: code, note: "Seguindo" })
    const after = await detail(code)
    expect(after.claim).toMatchObject({
      name: "Codex da cozinha",
      avatar: { palette: "brasa", icon: "cpu" },
    })
    const history = await read<TaskEventsPage>(
      await ws.call("GET", `/workspaces/tasks/${code}/events`)
    )
    const old = history.items.find((event) => event.kind === "claimed")
    expect(old).toMatchObject({
      actorName: "Codex no servidor",
      actorAvatar: { icon: "initials" },
    })
    expect(history.items[0]).toMatchObject({
      kind: "progress",
      actorName: "Codex da cozinha",
      actorAvatar: { palette: "brasa", icon: "cpu" },
    })

    const audit = await read<{
      entries: {
        action: string
        details: { changes?: { field: string }[] }
      }[]
    }>(await ws.call("GET", "/workspaces/audit?domain=agent"))
    const update = audit.entries.find(
      (entry) => entry.action === "agent.update"
    )
    expect(
      update?.details.changes?.map((change) => change.field).toSorted()
    ).toEqual(["avatar", "name"])
  })

  test("only a valid look is accepted, and only by the key's person", async () => {
    const bad = await ws.call("PATCH", `/workspaces/agents/keys/${agent.id}`, {
      avatar: { palette: "neon", icon: "robot" },
    })
    expect(bad.status).toBe(400)
    const badIcon = await ws.call(
      "PATCH",
      `/workspaces/agents/keys/${agent.id}`,
      {
        avatar: { palette: "oceano", icon: "dragon" },
      }
    )
    expect(badIcon.status).toBe(400)
    const empty = await ws.call(
      "PATCH",
      `/workspaces/agents/keys/${agent.id}`,
      {}
    )
    expect(empty.status).toBe(400)
    const missing = await ws.call("PATCH", "/workspaces/agents/keys/nope", {
      name: "Outro nome",
    })
    expect(missing.status).toBe(404)
  })
})

describe("revoking", () => {
  test("a revoked key stops working at once", async () => {
    expect((await tool(other.key, "list_projects", {})).isError).toBe(false)
    const res = await ws.call("DELETE", `/workspaces/agents/keys/${other.id}`)
    expect(res.status).toBe(200)
    const after = await post(
      { jsonrpc: "2.0", id: 5, method: "tools/list" },
      { authorization: `Bearer ${other.key}` }
    )
    expect(after.status).toBe(401)
  })

  test("what a revoked key wrote still shows its look", async () => {
    const code = (
      await read<TaskListPage>(
        await ws.call(
          "GET",
          `/workspaces/tasks?project=${projectId}&status=doing`
        )
      )
    ).items.find((row) => row.claimedByName === "Codex da cozinha")
    expect(code).toBeDefined()
    const history = await read<TaskEventsPage>(
      await ws.call("GET", `/workspaces/tasks/${code?.id}/events`)
    )
    expect(
      history.items.filter((event) => event.actorType === "agent").length
    ).toBeGreaterThan(0)
    for (const event of history.items.filter(
      (item) => item.actorType === "agent"
    )) {
      expect(event.actorAvatar).not.toBeNull()
    }
  })
})
