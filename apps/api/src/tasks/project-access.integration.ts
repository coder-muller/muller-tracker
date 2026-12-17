/* oxlint-disable eslint/no-await-in-loop -- steps are sequential on purpose */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { app } from "../app"
import { dispatch } from "../realtime/rooms"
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
  TaskListPage,
  TaskRow,
  WireProject,
} from "./shared"

/**
 * Which projects a member sees, through the real routes and database: the
 * lists, the detail by code or id, creating and editing, the audit log, the
 * live stream, and the screen that changes it. Owners, full-access members and
 * agent keys always see everything.
 */
let ws: TestWorkspace
let alpha: WireProject
let beta: WireProject
let alphaTask: TaskRow
let betaTask: TaskRow
let betaCode = ""
let alphaCode = ""
/** Sees Alpha only (and can read the audit log). */
let limited: TestMember
/** Nothing stored: sees every project, as every member did before. */
let everyone: TestMember
/** Every permission, with a stale limit stored: the limit never applies. */
let admin: TestMember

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

beforeAll(async () => {
  ws = await createTestWorkspace("access")
  alpha = await makeProject("Alpha", "AAA")
  beta = await makeProject("Beta", "BBB")
  const a = await makeTask(alpha.id, "Tarefa do Alpha")
  const b = await makeTask(beta.id, "Tarefa do Beta")
  alphaTask = a.task
  alphaCode = a.code
  betaTask = b.task
  betaCode = b.code
  limited = await addTestMember(ws, "limited", {
    permissions: { audit: ["read"] },
    projectIds: [alpha.id],
  })
  everyone = await addTestMember(ws, "everyone")
  admin = await addTestMember(ws, "admin", {
    full: true,
    projectIds: [alpha.id],
  })
})
afterAll(async () => {
  await ws.cleanup()
  await removeTestMembers(limited, everyone, admin)
})

describe("lists", () => {
  test("a limited member's rail has only their projects, with only their counts", async () => {
    const res = await limited.call("GET", "/workspaces/projects")
    const { projects } = await read<{ projects: WireProject[] }>(res)
    expect(projects.map((project) => project.key)).toEqual(["AAA"])
    expect(projects[0]?.counts.todo).toBe(1)
  })

  test("the owner, an admin and an unlimited member see every project", async () => {
    for (const who of [ws, admin, everyone]) {
      const res = await who.call("GET", "/workspaces/projects")
      const { projects } = await read<{ projects: WireProject[] }>(res)
      expect(projects.map((project) => project.key)).toEqual(["AAA", "BBB"])
    }
  })

  test("the all-projects task list holds only visible tasks, counts included", async () => {
    const res = await limited.call("GET", "/workspaces/tasks?project=all")
    const page = await read<TaskListPage>(res)
    expect(page.items.map((task) => task.id)).toEqual([alphaTask.id])
    expect(page.counts?.todo).toBe(1)

    for (const who of [ws, admin, everyone]) {
      const all = await read<TaskListPage>(
        await who.call("GET", "/workspaces/tasks?project=all")
      )
      expect(all.items).toHaveLength(2)
      expect(all.counts?.todo).toBe(2)
    }
  })

  test("asking for a hidden project's tasks is a not-found, by id or key", async () => {
    for (const ref of [beta.id, beta.key]) {
      const res = await limited.call("GET", `/workspaces/tasks?project=${ref}`)
      expect(res.status).toBe(404)
    }
    const own = await limited.call(
      "GET",
      `/workspaces/tasks?project=${alpha.id}`
    )
    expect(own.status).toBe(200)
  })
})

describe("one task", () => {
  test("a hidden project's task is a 404 by code and by id, like one that does not exist", async () => {
    const missing = await limited.call("GET", "/workspaces/tasks/ZZZ-99")
    for (const ref of [betaCode, betaTask.id]) {
      const res = await limited.call("GET", `/workspaces/tasks/${ref}`)
      expect(res.status).toBe(404)
    }
    expect(missing.status).toBe(404)

    const own = await limited.call("GET", `/workspaces/tasks/${alphaCode}`)
    expect(own.status).toBe(200)
    expect((await read<{ task: TaskDetail }>(own)).task.id).toBe(alphaTask.id)
  })

  test("every write on a hidden task is a 404 and changes nothing", async () => {
    const base = `/workspaces/tasks/${betaTask.id}`
    const attempts = [
      limited.call("PATCH", base, { title: "Invadida" }),
      limited.call("POST", `${base}/comments`, { body: "oi" }),
      limited.call("POST", `${base}/approve`),
      limited.call("POST", `${base}/return`, { comment: "volta" }),
      limited.call("POST", `${base}/complete`),
      limited.call("GET", `${base}/events`),
      limited.call("POST", `${base}/images/upload-url`, {
        contentType: "image/png",
        size: 1000,
      }),
      limited.call("DELETE", `${base}/images/x`),
    ]
    for (const res of await Promise.all(attempts)) {
      expect(res.status).toBe(404)
    }
    const after = await read<{ task: TaskDetail }>(
      await ws.call("GET", `/workspaces/tasks/${betaCode}`)
    )
    expect(after.task.title).toBe("Tarefa do Beta")
    expect(after.task.eventCount).toBe(1)
  })

  test("a limited member works normally on a visible task", async () => {
    const res = await limited.call(
      "POST",
      `/workspaces/tasks/${alphaTask.id}/comments`,
      { body: "Olá" }
    )
    expect(res.status).toBe(201)
  })

  test("everyone else reads the hidden task", async () => {
    for (const who of [ws, admin, everyone]) {
      const res = await who.call("GET", `/workspaces/tasks/${betaCode}`)
      expect(res.status).toBe(200)
    }
  })
})

describe("creating", () => {
  test("a limited member cannot create in a hidden project, and can in theirs", async () => {
    const hidden = await limited.call("POST", "/workspaces/tasks", {
      projectId: beta.id,
      title: "Intrusa",
    })
    expect(hidden.status).toBe(404)
    const own = await limited.call("POST", "/workspaces/tasks", {
      projectId: alpha.id,
      title: "Minha",
    })
    expect(own.status).toBe(201)
  })

  test("an admin creates anywhere", async () => {
    const res = await admin.call("POST", "/workspaces/tasks", {
      projectId: beta.id,
      title: "Do admin",
    })
    expect(res.status).toBe(201)
  })

  test("a project made later is not given to a limited member", async () => {
    const gamma = await makeProject("Gama", "GGG")
    const rail = await read<{ projects: WireProject[] }>(
      await limited.call("GET", "/workspaces/projects")
    )
    expect(rail.projects.map((project) => project.key)).toEqual(["AAA"])
    const res = await limited.call(
      "GET",
      `/workspaces/tasks?project=${gamma.id}`
    )
    expect(res.status).toBe(404)
  })

  test("a hidden project cannot be edited or archived by id", async () => {
    const withPower = await addTestMember(ws, "power", {
      permissions: { project: ["update", "archive"] },
      projectIds: [alpha.id],
    })
    try {
      const rename = await withPower.call(
        "PATCH",
        `/workspaces/projects/${beta.id}`,
        { name: "Outro nome" }
      )
      expect(rename.status).toBe(404)
      const archive = await withPower.call(
        "DELETE",
        `/workspaces/projects/${beta.id}`
      )
      expect(archive.status).toBe(404)
    } finally {
      await removeTestMembers(withPower)
    }
  })
})

describe("audit log", () => {
  test("a limited reader does not see entries about hidden projects", async () => {
    const res = await limited.call("GET", "/workspaces/audit?domain=project")
    const page = await read<{
      entries: { action: string; target: { label: string } | null }[]
    }>(res)
    const labels = page.entries.map((entry) => entry.target?.label)
    expect(labels).toContain("Alpha")
    expect(labels).not.toContain("Beta")
    expect(labels).not.toContain("Gama")

    const full = await read<typeof page>(
      await ws.call("GET", "/workspaces/audit?domain=project")
    )
    expect(full.entries.map((entry) => entry.target?.label)).toContain("Beta")
  })
})

describe("agents", () => {
  test("an agent key keeps seeing every project and task", async () => {
    const created = await ws.call("POST", "/workspaces/agents/keys", {
      name: "Agente",
    })
    const key = (await read<{ key: CreatedAgentKey }>(created)).key.key
    const call = async (name: string, args: Record<string, unknown>) => {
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
      const body = await read<{
        result?: { content?: { text?: string }[]; isError?: boolean }
      }>(res)
      return {
        isError: body.result?.isError === true,
        text: body.result?.content?.[0]?.text ?? "",
      }
    }
    const projects = await call("list_projects", {})
    expect(projects.text).toContain("AAA")
    expect(projects.text).toContain("BBB")
    const task = await call("get_task", { task: betaCode })
    expect(task.isError).toBe(false)
    expect(task.text).toContain("Tarefa do Beta")
  })
})

describe("changing it", () => {
  test("only someone who manages members may, and never for an owner or an admin", async () => {
    const asLimited = await limited.call(
      "PUT",
      `/workspaces/members/${everyone.memberId}/projects`,
      { allProjects: false, projectIds: [alpha.id] }
    )
    expect(asLimited.status).toBe(403)

    const forAdmin = await ws.call(
      "PUT",
      `/workspaces/members/${admin.memberId}/projects`,
      { allProjects: false, projectIds: [alpha.id] }
    )
    expect(forAdmin.status).toBe(400)

    const unknown = await ws.call(
      "PUT",
      `/workspaces/members/${everyone.memberId}/projects`,
      { allProjects: false, projectIds: ["nao-existe"] }
    )
    expect(unknown.status).toBe(404)
  })

  test("limiting and freeing a member takes effect at once and is audited", async () => {
    const limit = await ws.call(
      "PUT",
      `/workspaces/members/${everyone.memberId}/projects`,
      { allProjects: false, projectIds: [beta.id] }
    )
    expect(limit.status).toBe(200)

    const rail = await read<{ projects: WireProject[] }>(
      await everyone.call("GET", "/workspaces/projects")
    )
    expect(rail.projects.map((project) => project.key)).toEqual(["BBB"])
    const alphaRead = await everyone.call(
      "GET",
      `/workspaces/tasks/${alphaCode}`
    )
    expect(alphaRead.status).toBe(404)

    const members = await read<{
      members: {
        id: string
        projects: { allProjects: boolean; projectIds: string[] } | null
      }[]
    }>(await ws.call("GET", "/workspaces/members"))
    const row = members.members.find(
      (member) => member.id === everyone.memberId
    )
    expect(row?.projects).toEqual({
      allProjects: false,
      projectIds: [beta.id],
    })

    const audit = await read<{ entries: { action: string }[] }>(
      await ws.call("GET", "/workspaces/audit?domain=member")
    )
    expect(
      audit.entries.filter((entry) => entry.action === "member.projects")
    ).toHaveLength(1)

    const free = await ws.call(
      "PUT",
      `/workspaces/members/${everyone.memberId}/projects`,
      { allProjects: true, projectIds: [] }
    )
    expect(free.status).toBe(200)
    const back = await read<{ projects: WireProject[] }>(
      await everyone.call("GET", "/workspaces/projects")
    )
    expect(back.projects.map((project) => project.key)).toEqual([
      "AAA",
      "BBB",
      "GGG",
    ])
  })
})

/** Reads a live stream's frames as they arrive. */
async function openStream(who: { cookie: string }) {
  const res = await Promise.resolve(
    app.request(`/api/realtime?workspace=${ws.workspaceId}`, {
      headers: { cookie: who.cookie, accept: "text/event-stream" },
    })
  )
  expect(res.status).toBe(200)
  const reader = res.body?.getReader()
  const decoder = new TextDecoder()
  let text = ""
  const done = (async () => {
    for (;;) {
      const chunk = await reader?.read()
      if (!chunk || chunk.done) return
      text += decoder.decode(chunk.value, { stream: true })
    }
  })()
  await Bun.sleep(50)
  return {
    text: () => text,
    changes: () =>
      text.split("\n\n").filter((frame) => frame.includes("event: change")),
    close: async () => {
      await reader?.cancel()
      await done
    },
  }
}

describe("live stream", () => {
  test("a limited member hears only changes about their projects", async () => {
    const mine = await openStream(limited)
    const all = await openStream(admin)
    try {
      const change = (projects?: string[]) =>
        dispatch({
          kind: "change",
          workspaceId: ws.workspaceId,
          topics: ["tasks"],
          ...(projects ? { projects } : {}),
        })
      change([beta.id])
      await Bun.sleep(30)
      expect(mine.changes()).toHaveLength(0)
      expect(all.changes()).toHaveLength(1)

      change([alpha.id])
      change()
      await Bun.sleep(30)
      expect(mine.changes()).toHaveLength(2)
      expect(all.changes()).toHaveLength(3)
    } finally {
      await mine.close()
      await all.close()
    }
  })

  test("saving a member's project access closes their streams so they reconnect with the new limit", async () => {
    const stream = await openStream(everyone)
    try {
      const res = await ws.call(
        "PUT",
        `/workspaces/members/${everyone.memberId}/projects`,
        { allProjects: false, projectIds: [alpha.id] }
      )
      expect(res.status).toBe(200)
      // The route announces the revoke through Postgres NOTIFY, which this
      // suite has no listener for: it is dispatched as the listener would.
      dispatch({
        kind: "revoke",
        workspaceId: ws.workspaceId,
        userId: everyone.userId,
      })
      await Bun.sleep(50)
      expect(stream.text()).toContain("event: revoked")
    } finally {
      await stream.close()
    }
  })
})
