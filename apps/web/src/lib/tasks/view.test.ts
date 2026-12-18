import { describe, expect, test } from "bun:test"

import type { Project, TaskRow } from "@/lib/tasks/shared"
import {
  buildList,
  countByProject,
  countByStatus,
  countByView,
  parseStatuses,
  serializeStatuses,
  viewOf,
  VIEWS,
} from "@/lib/tasks/view"

function row(
  id: string,
  projectId: string,
  status: TaskRow["status"]
): TaskRow {
  return {
    id,
    projectId,
    number: Number(id.slice(1)),
    title: id,
    status,
    priority: "none",
    imageCount: 0,
    prUrl: null,
    working: false,
    claimedByName: null,
    claimedByAvatar: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  }
}

const project = (id: string): Project => ({
  id,
  key: id.toUpperCase(),
  name: id,
  mark: { shape: "anel", palette: "espectro" },
  logo: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  archivedAt: null,
  counts: { todo: 0, doing: 0, review: 0, approved: 0, done: 0 },
})

const rows = [
  row("t1", "a", "todo"),
  row("t2", "a", "review"),
  row("t3", "a", "done"),
  row("t4", "b", "doing"),
  row("t5", "a", "review"),
]

describe("status search", () => {
  test("absent is the default and the default is not written", () => {
    expect(parseStatuses(undefined)).toEqual(["review", "doing", "todo"])
    expect(serializeStatuses(["review", "doing", "todo"])).toBeUndefined()
  })

  test("a selection round-trips in the list's order", () => {
    expect(serializeStatuses(["done", "review"])).toBe("review,done")
    expect(parseStatuses("done,review")).toEqual(["review", "done"])
  })

  test("every chip off shows everything and is written all", () => {
    expect(serializeStatuses([])).toBe("all")
    expect(parseStatuses("all")).toEqual([])
  })

  test("garbage falls back to the default", () => {
    expect(parseStatuses("nope")).toEqual(["review", "doing", "todo"])
  })
})

describe("buildList", () => {
  test("one project: sections by status, review first, newest on top", () => {
    const view = buildList(
      rows,
      [project("a"), project("b")],
      {
        kind: "project",
        projectId: "a",
      },
      ["review", "doing", "todo"]
    )
    expect(view.rows.map((item) => item.id)).toEqual(["t5", "t2", "t1"])
    expect(view.items.map((item) => item.kind)).toEqual([
      "header",
      "row",
      "row",
      "header",
      "row",
    ])
  })

  test("every project: sections by project in the rail's order", () => {
    const view = buildList(
      rows,
      [project("b"), project("a")],
      { kind: "all" },
      ["review", "doing", "todo"]
    )
    expect(view.rows.map((item) => item.id)).toEqual(["t4", "t5", "t2", "t1"])
  })

  test("no chip on shows every status", () => {
    const view = buildList(
      rows,
      [project("a")],
      { kind: "project", projectId: "a" },
      []
    )
    expect(view.rows).toHaveLength(4)
  })
})

describe("views", () => {
  test("every tab round-trips through the URL", () => {
    for (const view of VIEWS) {
      const search = serializeStatuses(view.statuses)
      expect(viewOf(parseStatuses(search))).toBe(view.key)
    }
  })

  test("the default URL is Ativas", () => {
    expect(viewOf(parseStatuses(undefined))).toBe("active")
    expect(serializeStatuses(VIEWS[0]?.statuses ?? [])).toBeUndefined()
  })

  test("an old mix of chips selects no tab but still parses", () => {
    expect(viewOf(parseStatuses("todo,doing"))).toBeNull()
  })

  test("counts follow each tab's statuses", () => {
    const counts = countByView({
      todo: 3,
      doing: 2,
      review: 1,
      approved: 4,
      done: 5,
    })
    expect(counts).toEqual({
      active: 6,
      review: 1,
      approved: 4,
      done: 5,
      all: 15,
    })
  })
})

describe("counts", () => {
  test("per project and for all", () => {
    const counts = countByProject(rows)
    expect(counts.get("a")).toEqual({ open: 3, review: 2, working: false })
    expect(counts.get("all")?.open).toBe(4)
  })

  test("per status within the scope", () => {
    expect(
      countByStatus(rows, { kind: "project", projectId: "a" }).review
    ).toBe(2)
    expect(countByStatus(rows, { kind: "all" }).doing).toBe(1)
  })
})
