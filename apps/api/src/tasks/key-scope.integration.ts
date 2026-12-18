/* oxlint-disable eslint/no-await-in-loop -- steps are sequential on purpose */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { app } from "../app"
import type { PermissionMap } from "../workspaces/shared"
import {
  addTestMember,
  createTestWorkspace,
  read,
  removeTestMembers,
  type TestMember,
  type TestWorkspace,
} from "./integration-support"
import type {
  CreatedAgentKey,
  TaskDetail,
  TaskRow,
  WireProject,
} from "./shared"

/**
 * What an agent key may see and do follows the person who made it: the
 * projects they see, and the permission to use agent keys at all. Also the
 * rules around the project scope that came with it: a limited creator keeps
 * their project, nobody limits someone stronger, and the audit log does not
 * leak what a limited reader cannot see.
 */
let ws: TestWorkspace
let alpha: WireProject
let beta: WireProject
let alphaCode = ""
let betaCode = ""
let betaTask: TaskRow
/** Sees Alpha only; may make agent keys. */
let keyed: TestMember
let keyedKey: string
/** Nothing limits them, and they may manage members (but little else). */
let manager: TestMember
/** Holds more than `manager` does. */
let stronger: TestMember
/** Sees Alpha only; reads the audit log. */
let reader: TestMember
/** Sees Alpha only; may create projects. */
let creator: TestMember
/** Holds no agent permission. */
let noKeys: TestMember

async function makeProject(name: string, key: string) {
  const res = await ws.call("POST", "/workspaces/projects", { name, key })
  expect(res.status).toBe(201)
  return (await read<{ project: WireProject }>(res)).project
}

async function makeTask(projectId: string, title: string) {
  const res = await ws.call("POST", "/workspaces/tasks", { projectId, title })
  expect(res.status).toBe(201)
  return read<{ task: TaskRow; code: string }>(res)
}

async function mcp(key: string, name: string, args: Record<string, unknown>) {
  const res = await app.request("/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  })
  return res
}

async function tool(key: string, name: string, args: Record<string, unknown>) {
  const res = await mcp(key, name, args)
  expect(res.status).toBe(200)
  const body = await read<{
    result?: { content?: { text?: string }[]; isError?: boolean }
  }>(res)
  return {
    isError: body.result?.isError === true,
    text: body.result?.content?.[0]?.text ?? "",
  }
}

const AGENT: PermissionMap = { agent: ["create"] }

beforeAll(async () => {
  ws = await createTestWorkspace("keyscope")
  alpha = await makeProject("Alpha", "AAA")
  beta = await makeProject("Beta", "BBB")
  alphaCode = (await makeTask(alpha.id, "Tarefa do Alpha")).code
  const b = await makeTask(beta.id, "Tarefa do Beta")
  betaTask = b.task
  betaCode = b.code

  keyed = await addTestMember(ws, "keyed", {
    permissions: AGENT,
    projectIds: [alpha.id],
  })
  manager = await addTestMember(ws, "manager", {
    permissions: { ...AGENT, member: ["update"] },
  })
  stronger = await addTestMember(ws, "stronger", {
    permissions: { ...AGENT, member: ["update"], audit: ["read"] },
  })
  reader = await addTestMember(ws, "reader", {
    permissions: { ...AGENT, audit: ["read"] },
    projectIds: [alpha.id],
  })
  creator = await addTestMember(ws, "creator", {
    permissions: { ...AGENT, project: ["create"] },
    projectIds: [alpha.id],
  })
  noKeys = await addTestMember(ws, "nokeys", { permissions: {} })

  const made = await keyed.call("POST", "/workspaces/agents/keys", {
    name: "Agente limitado",
  })
  expect(made.status).toBe(201)
  keyedKey = (await read<{ key: CreatedAgentKey }>(made)).key.key
})
afterAll(async () => {
  await ws.cleanup()
  await removeTestMembers(keyed, manager, stronger, reader, creator, noKeys)
})

describe("an agent key of a limited member", () => {
  test("lists only the projects and tasks its owner sees", async () => {
    const projects = await tool(keyedKey, "list_projects", {})
    expect(projects.text).toContain("AAA")
    expect(projects.text).not.toContain("BBB")

    const all = await tool(keyedKey, "list_tasks", {
      status: ["todo", "doing", "review", "approved", "done"],
    })
    expect(all.text).toContain(alphaCode)
    expect(all.text).not.toContain(betaCode)

    const hidden = await tool(keyedKey, "list_tasks", { project: "BBB" })
    expect(hidden.isError).toBe(true)
  })

  test("answers every tool about a hidden task as it does for one that does not exist", async () => {
    const calls: [string, Record<string, unknown>][] = [
      ["get_task", {}],
      ["claim_task", {}],
      ["heartbeat", { note: "oi" }],
      ["comment", { body: "oi" }],
      ["link_pr", { url: "https://github.com/acme/app/pull/1" }],
      ["submit_for_review", { summary: "pronto" }],
      ["release_task", { reason: "não vou fazer" }],
      ["complete_task", {}],
      ["update_task", { title: "Invadida" }],
    ]
    for (const [name, extra] of calls) {
      const hidden = await tool(keyedKey, name, { task: betaCode, ...extra })
      const missing = await tool(keyedKey, name, { task: "ZZZ-99", ...extra })
      expect(hidden.isError).toBe(true)
      expect(missing.isError).toBe(true)
      // Same words but for the code they asked about: nothing tells them apart.
      expect(hidden.text.replaceAll(betaCode, "X")).toBe(
        missing.text.replaceAll("ZZZ-99", "X")
      )
    }
    // By id too.
    const byId = await tool(keyedKey, "get_task", { task: betaTask.id })
    expect(byId.isError).toBe(true)

    const created = await tool(keyedKey, "create_task", {
      project: "BBB",
      title: "Intrusa",
    })
    expect(created.isError).toBe(true)

    const after = await read<{ task: TaskDetail }>(
      await ws.call("GET", `/workspaces/tasks/${betaCode}`)
    )
    expect(after.task.title).toBe("Tarefa do Beta")
    expect(after.task.status).toBe("todo")
    expect(after.task.eventCount).toBe(1)
  })

  test("works normally on the tasks its owner sees", async () => {
    const read1 = await tool(keyedKey, "get_task", { task: alphaCode })
    expect(read1.isError).toBe(false)
    expect(read1.text).toContain("Tarefa do Alpha")

    const claimed = await tool(keyedKey, "claim_task", { task: alphaCode })
    expect(claimed.isError).toBe(false)
    const edited = await tool(keyedKey, "update_task", {
      task: alphaCode,
      title: "Alpha editada",
    })
    expect(edited.isError).toBe(false)
    const created = await tool(keyedKey, "create_task", {
      project: "AAA",
      title: "Do agente",
    })
    expect(created.isError).toBe(false)
  })

  test("an owner's key still sees everything", async () => {
    const made = await ws.call("POST", "/workspaces/agents/keys", {
      name: "Agente do dono",
    })
    const key = (await read<{ key: CreatedAgentKey }>(made)).key.key
    const projects = await tool(key, "list_projects", {})
    expect(projects.text).toContain("AAA")
    expect(projects.text).toContain("BBB")
    expect((await tool(key, "get_task", { task: betaCode })).isError).toBe(
      false
    )
  })

  test("follows the owner's scope as soon as it changes", async () => {
    const freed = await ws.call(
      "PUT",
      `/workspaces/members/${keyed.memberId}/projects`,
      { allProjects: true, projectIds: [] }
    )
    expect(freed.status).toBe(200)
    expect((await tool(keyedKey, "get_task", { task: betaCode })).isError).toBe(
      false
    )
    const limited = await ws.call(
      "PUT",
      `/workspaces/members/${keyed.memberId}/projects`,
      { allProjects: false, projectIds: [alpha.id] }
    )
    expect(limited.status).toBe(200)
    expect((await tool(keyedKey, "get_task", { task: betaCode })).isError).toBe(
      true
    )
  })
})

describe("the agent permission", () => {
  test("a member without it cannot create a key", async () => {
    const res = await noKeys.call("POST", "/workspaces/agents/keys", {
      name: "Não pode",
    })
    expect(res.status).toBe(403)
    const body = await read<{ error?: { message?: string } }>(res)
    expect(JSON.stringify(body)).toContain("agent keys")
  })

  test("turning it off keeps the keys listed but they stop authenticating", async () => {
    const made = await reader.call("POST", "/workspaces/agents/keys", {
      name: "Do leitor",
    })
    expect(made.status).toBe(201)
    const key = (await read<{ key: CreatedAgentKey }>(made)).key.key
    expect((await tool(key, "list_projects", {})).isError).toBe(false)

    const off = await ws.call(
      "PUT",
      `/workspaces/members/${reader.memberId}/access`,
      { permissions: { audit: ["read"] } }
    )
    expect(off.status).toBe(200)

    const denied = await mcp(key, "list_projects", {})
    expect(denied.status).toBe(403)
    const listed = await read<{ keys: { name: string }[] }>(
      await reader.call("GET", "/workspaces/agents/keys")
    )
    expect(listed.keys.map((item) => item.name)).toContain("Do leitor")
    const create = await reader.call("POST", "/workspaces/agents/keys", {
      name: "Outra",
    })
    expect(create.status).toBe(403)

    const on = await ws.call(
      "PUT",
      `/workspaces/members/${reader.memberId}/access`,
      { permissions: { audit: ["read"], agent: ["create"] } }
    )
    expect(on.status).toBe(200)
    expect((await tool(key, "list_projects", {})).isError).toBe(false)
  })
})

describe("creating a project while limited", () => {
  test("the creator gets 201, sees the project, and the others do not", async () => {
    const res = await creator.call("POST", "/workspaces/projects", {
      name: "Do criador",
      key: "CRI",
    })
    expect(res.status).toBe(201)
    const { project } = await read<{ project: WireProject }>(res)

    const rail = await read<{ projects: WireProject[] }>(
      await creator.call("GET", "/workspaces/projects")
    )
    expect(rail.projects.map((item) => item.key).toSorted()).toEqual([
      "AAA",
      "CRI",
    ])
    const task = await creator.call("POST", "/workspaces/tasks", {
      projectId: project.id,
      title: "Na minha",
    })
    expect(task.status).toBe(201)

    const others = await read<{ projects: WireProject[] }>(
      await keyed.call("GET", "/workspaces/projects")
    )
    expect(others.projects.map((item) => item.key)).toEqual(["AAA"])
  })
})

describe("restricting someone stronger", () => {
  test("is refused, and allowed for someone who holds as much", async () => {
    const refused = await manager.call(
      "PUT",
      `/workspaces/members/${stronger.memberId}/projects`,
      { allProjects: false, projectIds: [alpha.id] }
    )
    expect(refused.status).toBe(403)
    const body = await read<{ error?: { code?: string } }>(refused)
    expect(JSON.stringify(body)).toContain("PERMISSION_NOT_GRANTABLE")

    const peer = await manager.call(
      "PUT",
      `/workspaces/members/${noKeys.memberId}/projects`,
      { allProjects: false, projectIds: [alpha.id] }
    )
    expect(peer.status).toBe(200)
  })
})

describe("members list and audit for a limited reader", () => {
  test("a limited manager does not read what others see", async () => {
    const limitedManager = await addTestMember(ws, "limitedmanager", {
      permissions: { member: ["update"] },
      projectIds: [alpha.id],
    })
    try {
      const res = await limitedManager.call("GET", "/workspaces/members")
      const { members } = await read<{
        members: { id: string; projects: unknown }[]
      }>(res)
      expect(members.length).toBeGreaterThan(1)
      for (const member of members) expect(member.projects).toBeNull()

      const owner = await read<{
        members: { id: string; projects: unknown }[]
      }>(await ws.call("GET", "/workspaces/members"))
      expect(
        owner.members.find((member) => member.id === keyed.memberId)?.projects
      ).not.toBeNull()
    } finally {
      await removeTestMembers(limitedManager)
    }
  })

  test("sees no task entries of hidden projects and no member.projects", async () => {
    // Hidden-project activity by the owner, and a project-access change.
    await ws.call("PATCH", `/workspaces/tasks/${betaCode}`, {
      title: "Beta mexida",
    })
    await ws.call("POST", `/workspaces/tasks/${betaCode}/comments`, {
      body: "oi",
    })
    const approve = await ws.call(
      "PUT",
      `/workspaces/members/${noKeys.memberId}/projects`,
      { allProjects: false, projectIds: [beta.id] }
    )
    expect(approve.status).toBe(200)

    type Page = {
      entries: {
        action: string
        target: { label: string } | null
        details: { note?: string; projectId?: string }
      }[]
    }
    const seen = await read<Page>(
      await reader.call("GET", "/workspaces/audit?limit=100")
    )
    const actions = seen.entries.map((entry) => entry.action)
    expect(actions).not.toContain("member.projects")
    for (const entry of seen.entries.filter((item) =>
      item.action.startsWith("task.")
    )) {
      expect(entry.details.note?.startsWith("AAA-")).toBe(true)
      expect(entry.details.projectId).toBe(alpha.id)
    }
    expect(
      seen.entries.some((entry) => entry.details.note?.startsWith("BBB-"))
    ).toBe(false)

    const owner = await read<Page>(
      await ws.call("GET", "/workspaces/audit?limit=100")
    )
    expect(owner.entries.map((entry) => entry.action)).toContain(
      "member.projects"
    )
    expect(
      owner.entries.some((entry) => entry.details.note?.startsWith("BBB-"))
    ).toBe(true)
  })
})
