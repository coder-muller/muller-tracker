import { describe, expect, test } from "bun:test"

import { compileQuery } from "@/lib/tasks/query"
import {
  keepTrilhoSearch,
  parseTrilhoSearch,
  readTrilhoSearch,
} from "@/lib/tasks/search"
import type { Project, TaskRow, TaskStatus } from "@/lib/tasks/shared"
import {
  activeFilterCount,
  buildList,
  countByPriority,
  countByProject,
  countByStatus,
  isDefaultFilter,
  parsePriorities,
  parseStatuses,
  serializePriorities,
  serializeStatuses,
  togglePriority,
  toggleStatus,
  type ListFilter,
} from "@/lib/tasks/view"

function row(
  id: string,
  projectId: string,
  status: TaskRow["status"],
  priority: TaskRow["priority"] = "none",
  title = id
): TaskRow {
  return {
    id,
    projectId,
    number: Number(id.slice(1)),
    title,
    status,
    priority,
    imageCount: 0,
    prUrl: null,
    working: false,
    claimedByName: null,
    claimedByAvatar: null,
    claimedAt: null,
    lastSignalAt: null,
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

const DEFAULT: TaskStatus[] = ["review", "doing", "todo"]
const EVERY: TaskStatus[] = ["review", "approved", "doing", "todo", "done"]

const filter = (over: Partial<ListFilter> = {}): ListFilter => ({
  statuses: DEFAULT,
  priorities: [],
  query: null,
  ...over,
})

describe("status search", () => {
  test("absent is the default and the default is not written", () => {
    expect(parseStatuses(undefined)).toEqual(DEFAULT)
    expect(serializeStatuses(DEFAULT)).toBeUndefined()
  })

  test("a selection round-trips in the list's order", () => {
    expect(serializeStatuses(["done", "review"])).toBe("review,done")
    expect(parseStatuses("done,review")).toEqual(["review", "done"])
  })

  test("every status is written all, and an old all link still means it", () => {
    expect(serializeStatuses(EVERY)).toBe("all")
    expect(parseStatuses("all")).toEqual(EVERY)
    expect(parseStatuses("review,approved,doing,todo,done")).toEqual(EVERY)
  })

  test("none marked is written none", () => {
    expect(serializeStatuses([])).toBe("none")
    expect(parseStatuses("none")).toEqual([])
  })

  test("garbage falls back to the default", () => {
    expect(parseStatuses("nope")).toEqual(DEFAULT)
    expect(parseStatuses(42)).toEqual(DEFAULT)
    expect(parseStatuses("")).toEqual(DEFAULT)
  })
})

describe("priority search", () => {
  test("absent is no filter", () => {
    expect(parsePriorities(undefined)).toEqual([])
    expect(serializePriorities([])).toBeUndefined()
  })

  test("a selection round-trips in the menu's order", () => {
    expect(serializePriorities(["none", "urgent"])).toBe("urgent,none")
    expect(parsePriorities("none,urgent")).toEqual(["urgent", "none"])
  })

  test("what is not a priority is dropped", () => {
    expect(parsePriorities("high,nope")).toEqual(["high"])
    expect(parsePriorities("nope")).toEqual([])
    expect(parsePriorities(["high"])).toEqual([])
  })
})

describe("marking filters", () => {
  test("toggling a status adds or removes it in the list's order", () => {
    expect(toggleStatus(DEFAULT, "done")).toEqual([
      "review",
      "doing",
      "todo",
      "done",
    ])
    expect(toggleStatus(DEFAULT, "approved")).toEqual([
      "review",
      "approved",
      "doing",
      "todo",
    ])
    expect(toggleStatus(DEFAULT, "todo")).toEqual(["review", "doing"])
  })

  test("the last status can be unmarked: none marked shows nothing", () => {
    expect(toggleStatus(["todo"], "todo")).toEqual([])
    expect(serializeStatuses(toggleStatus(["todo"], "todo"))).toBe("none")
  })

  test("toggling a priority keeps the menu's order", () => {
    expect(togglePriority([], "low")).toEqual(["low"])
    expect(togglePriority(["low"], "urgent")).toEqual(["urgent", "low"])
    expect(togglePriority(["urgent", "low"], "urgent")).toEqual(["low"])
  })
})

describe("the filter button", () => {
  test("the default counts nothing", () => {
    expect(isDefaultFilter(DEFAULT, [])).toBe(true)
    expect(activeFilterCount(DEFAULT, [])).toBe(0)
  })

  test("a changed status set counts one, however many it holds", () => {
    expect(isDefaultFilter(["done"], [])).toBe(false)
    expect(activeFilterCount(["done"], [])).toBe(1)
    expect(activeFilterCount(EVERY, [])).toBe(1)
    expect(activeFilterCount([], [])).toBe(1)
  })

  test("each priority counts one", () => {
    expect(isDefaultFilter(DEFAULT, ["high"])).toBe(false)
    expect(activeFilterCount(DEFAULT, ["high"])).toBe(1)
    expect(activeFilterCount(DEFAULT, ["high", "low"])).toBe(2)
    expect(activeFilterCount(["done"], ["high", "low"])).toBe(3)
  })
})

describe("the URL of the list", () => {
  test("only what differs from the default is written", () => {
    expect(parseTrilhoSearch({})).toEqual({})
    expect(
      parseTrilhoSearch({ status: "done", prio: "high,urgent", q: "tra 5" })
    ).toEqual({ status: "done", prio: "urgent,high", q: "tra 5" })
  })

  test("garbage and blank search are dropped", () => {
    expect(
      parseTrilhoSearch({ status: "nope", prio: "nope", q: "   ", all: "x" })
    ).toEqual({})
    expect(parseTrilhoSearch({ q: 5 })).toEqual({})
  })

  test("an old link keeps working", () => {
    expect(parseTrilhoSearch({ status: "all" })).toEqual({ status: "all" })
    expect(parseTrilhoSearch({ status: "todo,doing", all: "1" })).toEqual({
      status: "doing,todo",
      all: true,
    })
  })

  test("a long search is cut", () => {
    expect(parseTrilhoSearch({ q: "a".repeat(500) }).q).toHaveLength(120)
  })

  test("reading the search gives the filters back", () => {
    const read = readTrilhoSearch({ status: "done", prio: "low", q: "ação" })
    expect(read).toEqual({
      statuses: ["done"],
      priorities: ["low"],
      query: "ação",
      all: false,
    })
    expect(keepTrilhoSearch(read)).toEqual({
      status: "done",
      prio: "low",
      q: "ação",
    })
    expect(keepTrilhoSearch(readTrilhoSearch(undefined))).toEqual({})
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
      filter()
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
      filter()
    )
    expect(view.rows.map((item) => item.id)).toEqual(["t4", "t5", "t2", "t1"])
  })

  test("every status marked shows them all", () => {
    const view = buildList(
      rows,
      [project("a")],
      { kind: "project", projectId: "a" },
      filter({ statuses: EVERY })
    )
    expect(view.rows).toHaveLength(4)
  })

  test("none marked shows nothing", () => {
    const view = buildList(
      rows,
      [project("a")],
      { kind: "project", projectId: "a" },
      filter({ statuses: [] })
    )
    expect(view.rows).toHaveLength(0)
    expect(view.items).toHaveLength(0)
  })

  test("priorities narrow the list; none marked is any priority", () => {
    const list = [
      row("t1", "a", "todo", "urgent"),
      row("t2", "a", "todo", "low"),
      row("t3", "a", "todo", "none"),
    ]
    const scope = { kind: "all" } as const
    const ids = (priorities: TaskRow["priority"][]) =>
      buildList(list, [project("a")], scope, filter({ priorities })).rows.map(
        (item) => item.id
      )
    expect(ids([])).toEqual(["t3", "t2", "t1"])
    expect(ids(["urgent", "none"])).toEqual(["t3", "t1"])
  })

  test("the search looks at the title and the code, with the other filters", () => {
    const list = [
      row("t5", "a", "todo", "none", "Revisar a ação do botão"),
      row("t6", "a", "todo", "none", "Outra coisa"),
      row("t7", "a", "done", "none", "Ação concluída"),
    ]
    const scope = { kind: "all" } as const
    const ids = (raw: string, statuses: TaskStatus[] = DEFAULT) =>
      buildList(
        list,
        [project("a")],
        scope,
        filter({ statuses, query: compileQuery(raw) })
      ).rows.map((item) => item.id)
    expect(ids("acao")).toEqual(["t5"])
    expect(ids("acao", EVERY)).toEqual(["t5", "t7"])
    expect(ids("a 6")).toEqual(["t6"])
    expect(ids("A-5")).toEqual(["t5"])
    expect(ids("sem resultado")).toEqual([])
    expect(ids("")).toEqual(["t6", "t5"])
  })

  test("a task being created has no code, only its title to answer to", () => {
    const pending = { ...row("t8", "a", "todo", "none", "Nova"), number: 0 }
    const scope = { kind: "all" } as const
    const ids = (raw: string) =>
      buildList(
        [pending],
        [project("a")],
        scope,
        filter({ query: compileQuery(raw) })
      ).rows.length
    expect(ids("a")).toBe(1)
    expect(ids("a 0")).toBe(0)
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

  test("per priority within the scope", () => {
    const list = [
      row("t1", "a", "todo", "high"),
      row("t2", "b", "todo", "high"),
      row("t3", "a", "done", "none"),
    ]
    expect(countByPriority(list, { kind: "all" })).toEqual({
      urgent: 0,
      high: 2,
      medium: 0,
      low: 0,
      none: 1,
    })
    expect(
      countByPriority(list, { kind: "project", projectId: "a" }).high
    ).toBe(1)
  })
})
