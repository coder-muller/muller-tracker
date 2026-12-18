/* oxlint-disable eslint/no-await-in-loop -- pages and comments are sequential on purpose */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { getDb } from "../db"
import { taskEvents } from "../db/schema"
import { eventRow } from "./actor"
import { newId } from "./ids"
import {
  createTestWorkspace,
  read,
  type TestWorkspace,
} from "./integration-support"
import type {
  TaskDetail,
  TaskEventsPage,
  TaskListPage,
  TaskRow,
  WireProject,
} from "./shared"

/**
 * Projects and tasks through the real routes and the real database: the
 * numbering, the lists, the status flow a person drives, and the history.
 */
let ws: TestWorkspace
let project: WireProject

beforeAll(async () => {
  ws = await createTestWorkspace("tasks")
})
afterAll(async () => {
  await ws.cleanup()
})

async function createTask(title: string, extra: Record<string, unknown> = {}) {
  const res = await ws.call("POST", "/workspaces/tasks", {
    projectId: project.id,
    title,
    ...extra,
  })
  expect(res.status).toBe(201)
  return read<{ task: TaskRow; code: string }>(res)
}

async function detailOf(id: string) {
  const res = await ws.call("GET", `/workspaces/tasks/${id}`)
  expect(res.status).toBe(200)
  return (await read<{ task: TaskDetail }>(res)).task
}

describe("projects", () => {
  test("creates one with a suggested key and a mark, and audits it", async () => {
    const res = await ws.call("POST", "/workspaces/projects", {
      name: "Müller Calendar",
    })
    expect(res.status).toBe(201)
    project = (await read<{ project: WireProject }>(res)).project
    expect(project.key).toBe("CAL")
    expect(project.mark.shape).toBeString()
    expect(project.counts).toEqual({
      todo: 0,
      doing: 0,
      review: 0,
      approved: 0,
      done: 0,
    })

    const audit = await ws.call("GET", "/workspaces/audit?domain=project")
    expect(audit.status).toBe(200)
    const page = await read<{ entries: { action: string }[] }>(audit)
    expect(page.entries.map((entry) => entry.action)).toContain(
      "project.create"
    )
  })

  test("a key is unique in the workspace, whatever the case", async () => {
    const taken = await ws.call("POST", "/workspaces/projects", {
      name: "Outro",
      key: "cal",
    })
    expect(taken.status).toBe(409)
    expect((await read<{ code: string }>(taken)).code).toBe("PROJECT_KEY_TAKEN")

    const bad = await ws.call("POST", "/workspaces/projects", {
      name: "Outro",
      key: "C4L",
    })
    expect(bad.status).toBe(400)
  })

  test("the key is fixed after creation", async () => {
    const res = await ws.call("PATCH", `/workspaces/projects/${project.id}`, {
      key: "NEW",
    })
    expect(res.status).toBe(400)
    const renamed = await ws.call(
      "PATCH",
      `/workspaces/projects/${project.id}`,
      { name: "Calendar" }
    )
    expect(renamed.status).toBe(200)
    expect((await read<{ project: WireProject }>(renamed)).project.name).toBe(
      "Calendar"
    )
  })
})

describe("creating tasks", () => {
  test("numbers count from 1 per project and a code reads CAL-n", async () => {
    const first = await createTask("Primeira")
    const second = await createTask("Segunda", { priority: "high" })
    expect(first.code).toBe("CAL-1")
    expect(second.code).toBe("CAL-2")
    expect(second.task.priority).toBe("high")
    expect(first.task.status).toBe("todo")
  })

  test("concurrent creations never share a number", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, index) => createTask(`Paralela ${index}`))
    )
    const numbers = results
      .map((result) => result.task.number)
      .toSorted((a, b) => a - b)
    expect(numbers).toEqual(Array.from({ length: 12 }, (_, index) => index + 3))
  })

  test("validates the title and the project", async () => {
    const empty = await ws.call("POST", "/workspaces/tasks", {
      projectId: project.id,
      title: "   ",
    })
    expect(empty.status).toBe(400)
    const missing = await ws.call("POST", "/workspaces/tasks", {
      projectId: "nope",
      title: "x",
    })
    expect(missing.status).toBe(404)
  })

  test("a title is a single line", async () => {
    for (const title of ["a\nb", "a\rb", "a\u0000b"]) {
      const res = await ws.call("POST", "/workspaces/tasks", {
        projectId: project.id,
        title,
      })
      expect(res.status).toBe(400)
    }
    const { task } = await createTask("Linha única")
    const patch = await ws.call("PATCH", `/workspaces/tasks/${task.id}`, {
      title: "duas\nlinhas",
    })
    expect(patch.status).toBe(400)
  })

  test("a 20k-character CJK description is accepted, and 20k+1 is a validation error, not a 413", async () => {
    const ok = await ws.call("POST", "/workspaces/tasks", {
      projectId: project.id,
      title: "Longa",
      description: "漢".repeat(20_000),
    })
    expect(ok.status).toBe(201)
    const tooLong = await ws.call("POST", "/workspaces/tasks", {
      projectId: project.id,
      title: "Longa demais",
      description: "漢".repeat(20_001),
    })
    expect(tooLong.status).toBe(400)
  })

  test("the detail carries the history and the creator", async () => {
    const { task } = await createTask("Com detalhe", {
      description: "## Passos\n1. Abrir",
    })
    const detail = await detailOf(task.id)
    expect(detail.code).toMatch(/^CAL-\d+$/)
    expect(detail.description).toContain("Passos")
    expect(detail.createdBy).toEqual({
      name: ws.userName,
      agent: false,
      avatar: null,
    })
    expect(detail.eventCount).toBe(1)
    expect(detail.latestEvent?.kind).toBe("created")
    expect(detail.images).toEqual([])
    expect(detail.claim).toBeNull()
  })

  test("a code works wherever an id does", async () => {
    const { task, code } = await createTask("Pelo código")
    const byCode = await detailOf(code)
    expect(byCode.id).toBe(task.id)
  })
})

describe("lists", () => {
  test("order by status rank then newest first, and page with a cursor", async () => {
    const a = await createTask("Lista A")
    const b = await createTask("Lista B")
    await ws.call("PATCH", `/workspaces/tasks/${a.task.id}`, {
      status: "review",
    })
    await ws.call("PATCH", `/workspaces/tasks/${b.task.id}`, {
      status: "review",
    })

    const all: TaskRow[] = []
    let cursor: string | null = null
    let counts: TaskListPage["counts"]
    for (let pages = 0; pages < 20; pages++) {
      const res: Response = await ws.call(
        "GET",
        `/workspaces/tasks?project=${project.id}&limit=5${cursor ? `&cursor=${cursor}` : ""}`
      )
      expect(res.status).toBe(200)
      const page: TaskListPage = await read<TaskListPage>(res)
      if (!cursor) counts = page.counts
      else expect(page.counts).toBeUndefined()
      all.push(...page.items)
      cursor = page.nextCursor
      if (!cursor) break
    }

    // Review comes first, newest first inside it.
    expect(all.slice(0, 2).map((row) => row.id)).toEqual([b.task.id, a.task.id])
    expect(new Set(all.map((row) => row.id)).size).toBe(all.length)
    expect(counts?.review).toBe(2)
    expect(all.length).toBe(
      Object.values(counts ?? {}).reduce((sum, value) => sum + value, 0)
    )
    const ranks = all.map((row) =>
      ["review", "approved", "doing", "todo", "done"].indexOf(row.status)
    )
    expect(ranks).toEqual(ranks.toSorted((x, y) => x - y))
  })

  test("filters by status and by project", async () => {
    const res = await ws.call(
      "GET",
      "/workspaces/tasks?project=all&status=review,done"
    )
    const page = await read<TaskListPage>(res)
    expect(page.items.length).toBeGreaterThan(0)
    expect(page.items.every((row) => row.status === "review")).toBe(true)

    const bad = await ws.call("GET", "/workspaces/tasks?status=nope")
    expect(bad.status).toBe(400)
    const foreign = await ws.call("GET", "/workspaces/tasks?project=nope")
    expect(foreign.status).toBe(404)
    const cursor = await ws.call("GET", "/workspaces/tasks?cursor=junk")
    expect(cursor.status).toBe(400)
  })

  test("the projects list carries counts per status", async () => {
    const res = await ws.call("GET", "/workspaces/projects")
    const { projects } = await read<{ projects: WireProject[] }>(res)
    const found = projects.find((row) => row.id === project.id)
    expect(found?.counts.review).toBeGreaterThanOrEqual(2)
  })
})

describe("the status flow a person drives", () => {
  test("approve only from review, return needs a comment, complete only from approved", async () => {
    const { task } = await createTask("Fluxo")
    const base = `/workspaces/tasks/${task.id}`

    expect((await ws.call("POST", `${base}/approve`)).status).toBe(409)
    expect((await ws.call("POST", `${base}/complete`)).status).toBe(409)

    await ws.call("PATCH", base, { status: "review" })
    const noComment = await ws.call("POST", `${base}/return`, {})
    expect(noComment.status).toBe(400)
    const blank = await ws.call("POST", `${base}/return`, { comment: "  " })
    expect(blank.status).toBe(400)

    const returned = await ws.call("POST", `${base}/return`, {
      comment: "Faltou tratar o fuso horário",
    })
    expect(returned.status).toBe(200)
    expect((await read<{ task: TaskDetail }>(returned)).task.status).toBe(
      "todo"
    )

    await ws.call("PATCH", base, { status: "review" })
    const approved = await ws.call("POST", `${base}/approve`)
    expect((await read<{ task: TaskDetail }>(approved)).task.status).toBe(
      "approved"
    )
    expect((await ws.call("POST", `${base}/approve`)).status).toBe(409)

    const done = await ws.call("POST", `${base}/complete`)
    expect((await read<{ task: TaskDetail }>(done)).task.status).toBe("done")

    const events = await read<TaskEventsPage>(
      await ws.call("GET", `${base}/events`)
    )
    const returnedEvent = events.items.find((event) => event.data?.returned)
    expect(returnedEvent?.body).toBe("Faltou tratar o fuso horário")
    expect(returnedEvent?.data).toEqual({
      from: "review",
      to: "todo",
      returned: true,
    })
    expect(events.items[0]?.kind).toBe("status")
  })

  test("a returned approved task goes back to todo too", async () => {
    const { task } = await createTask("Aprovada e devolvida")
    const base = `/workspaces/tasks/${task.id}`
    await ws.call("PATCH", base, { status: "approved" })
    const res = await ws.call("POST", `${base}/return`, {
      comment: "Mudou o escopo",
    })
    expect(res.status).toBe(200)
    expect((await read<{ task: TaskDetail }>(res)).task.status).toBe("todo")
  })

  test("the PR link is cleaned up, validated and recorded", async () => {
    const { task } = await createTask("Com PR")
    const base = `/workspaces/tasks/${task.id}`
    const bad = await ws.call("PATCH", base, {
      prUrl: "https://gitlab.com/a/b/pull/1",
    })
    expect(bad.status).toBe(400)
    expect((await read<{ code: string }>(bad)).code).toBe("INVALID_PR_URL")

    const ok = await ws.call("PATCH", base, {
      prUrl:
        "https://github.com/coder-muller/muller-tracker/pull/62/files#diff",
    })
    expect(ok.status).toBe(200)
    expect((await read<{ task: TaskDetail }>(ok)).task.prUrl).toBe(
      "https://github.com/coder-muller/muller-tracker/pull/62"
    )
    const cleared = await ws.call("PATCH", base, { prUrl: "" })
    expect((await read<{ task: TaskDetail }>(cleared)).task.prUrl).toBeNull()
  })

  test("an edit that changes nothing writes nothing", async () => {
    const { task } = await createTask("Sem mudança")
    const before = await detailOf(task.id)
    await ws.call("PATCH", `/workspaces/tasks/${task.id}`, {
      title: "Sem mudança",
    })
    expect((await detailOf(task.id)).eventCount).toBe(before.eventCount)
  })
})

describe("history", () => {
  test("pages 50 then 20, newest first, with a stable order", async () => {
    const { task } = await createTask("Muito comentada")
    const base = `/workspaces/tasks/${task.id}`
    // The per-user write limit is 120 a minute, so the bulk goes in directly.
    const actor = {
      type: "user",
      userId: ws.userId,
      name: ws.userName,
    } as const
    await getDb()
      .insert(taskEvents)
      .values(
        Array.from({ length: 79 }, (_, index) =>
          eventRow(
            { organizationId: ws.workspaceId, taskId: task.id, actor },
            { kind: "comment", body: `Comentário ${index + 1}` }
          )
        )
      )
    const last = await ws.call("POST", `${base}/comments`, {
      body: "Comentário 80",
    })
    expect(last.status).toBe(201)

    const first = await read<TaskEventsPage>(
      await ws.call("GET", `${base}/events`)
    )
    expect(first.items).toHaveLength(50)
    expect(first.items[0]?.body).toBe("Comentário 80")
    expect(first.nextCursor).toBe(first.items[49]?.id ?? null)

    const second = await read<TaskEventsPage>(
      await ws.call("GET", `${base}/events?cursor=${first.nextCursor}`)
    )
    expect(second.items).toHaveLength(20)
    expect(second.items[0]?.body).toBe("Comentário 30")

    const third = await read<TaskEventsPage>(
      await ws.call("GET", `${base}/events?cursor=${second.nextCursor}`)
    )
    // 80 comments and the "created" entry: 81 - 70 = 11 left.
    expect(third.items).toHaveLength(11)
    expect(third.nextCursor).toBeNull()
    expect(third.items.at(-1)?.kind).toBe("created")

    const ids = [...first.items, ...second.items, ...third.items].map(
      (event) => event.id
    )
    expect(new Set(ids).size).toBe(81)
    expect(ids).toEqual(ids.toSorted().toReversed())
    expect((await detailOf(task.id)).eventCount).toBe(81)
  })

  test("a comment needs a body and a real cursor", async () => {
    const { task } = await createTask("Validação")
    const base = `/workspaces/tasks/${task.id}`
    expect(
      (await ws.call("POST", `${base}/comments`, { body: " " })).status
    ).toBe(400)
    expect((await ws.call("GET", `${base}/events?cursor=junk`)).status).toBe(
      400
    )
    const other = await ws.call("GET", `/workspaces/tasks/${newId()}/events`)
    expect(other.status).toBe(404)
  })
})

describe("archiving and deleting", () => {
  test("an archived project leaves the all-projects list but keeps its codes", async () => {
    const res = await ws.call("POST", "/workspaces/projects", {
      name: "Arquivável",
      key: "ARQ",
    })
    const archivable = (await read<{ project: WireProject }>(res)).project
    const made = await ws.call("POST", "/workspaces/tasks", {
      projectId: archivable.id,
      title: "Sobrevive",
    })
    expect(made.status).toBe(201)

    expect(
      (await ws.call("DELETE", `/workspaces/projects/${archivable.id}`)).status
    ).toBe(200)
    const newTask = await ws.call("POST", "/workspaces/tasks", {
      projectId: archivable.id,
      title: "Não cabe",
    })
    expect(newTask.status).toBe(404)

    const all = await read<TaskListPage>(
      await ws.call("GET", "/workspaces/tasks?project=all")
    )
    expect(all.items.some((row) => row.projectId === archivable.id)).toBe(false)
    const own = await read<TaskListPage>(
      await ws.call("GET", `/workspaces/tasks?project=${archivable.id}`)
    )
    expect(own.items).toHaveLength(1)

    const projects = await read<{ projects: WireProject[] }>(
      await ws.call("GET", "/workspaces/projects")
    )
    expect(projects.projects.some((row) => row.id === archivable.id)).toBe(
      false
    )
  })

  test("the owner deletes a task and it is audited", async () => {
    const { task, code } = await createTask("Para apagar")
    const res = await ws.call("DELETE", `/workspaces/tasks/${task.id}`)
    expect(res.status).toBe(200)
    expect((await ws.call("GET", `/workspaces/tasks/${task.id}`)).status).toBe(
      404
    )
    const audit = await read<{
      entries: { action: string; target: { label: string } | null }[]
    }>(await ws.call("GET", "/workspaces/audit?domain=task"))
    expect(audit.entries[0]?.action).toBe("task.delete")
    expect(audit.entries[0]?.target?.label).toContain(code)
  })
})
