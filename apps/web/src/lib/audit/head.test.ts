import { describe, expect, test } from "bun:test"

import type { AuditPage, WireAuditEntry } from "api/audit-shared"

import { mergeAuditHead } from "./head"

function row(id: string): WireAuditEntry {
  return {
    id,
    action: "member.join",
    domain: "member",
    risk: "low",
    // Later letters are newer.
    at: new Date(Date.UTC(2026, 11, 5, 15, 0, id.charCodeAt(0))).toISOString(),
    actor: null,
    target: null,
    details: {},
    hasData: false,
  }
}

const page = (ids: string[], nextCursor: string | null = null): AuditPage => ({
  entries: ids.map(row),
  nextCursor,
})

const data = (pages: AuditPage[]) => ({
  pages,
  pageParams: pages.map((_, index) => (index === 0 ? null : `c${index}`)),
})

const ids = (list: ReturnType<typeof mergeAuditHead>) =>
  list?.pages.map((item) => item.entries.map((entry) => entry.id))

describe("mergeAuditHead", () => {
  test("does nothing for a list that is not cached", () => {
    expect(mergeAuditHead(undefined, page(["a"]))).toBeUndefined()
  })

  test("puts the arrivals on top and leaves the later pages alone", () => {
    const old = data([page(["c", "b"], "after-b"), page(["a"], null)])
    const merged = mergeAuditHead(old, page(["e", "d", "c", "b"], "after-b2"))
    expect(ids(merged)).toEqual([["e", "d", "c", "b"], ["a"]])
    // The cursors of the pages already loaded still hang together.
    expect(merged?.pages[0]?.nextCursor).toBe("after-b")
    expect(merged?.pages[1]).toBe(old.pages[1])
    expect(merged?.pageParams).toBe(old.pageParams)
  })

  test("nothing new keeps every row where it was", () => {
    const old = data([page(["b", "a"], "x")])
    expect(ids(mergeAuditHead(old, page(["b", "a"])))).toEqual([["b", "a"]])
  })

  test("a row in both pages takes the fresh copy", () => {
    const fresh = page(["b", "a"])
    const [renamed] = fresh.entries
    if (!renamed) throw new Error("no rows")
    renamed.actor = { id: "u1", name: "Ana", image: null }
    const merged = mergeAuditHead(data([page(["b", "a"], "x")]), fresh)
    expect(merged?.pages[0]?.entries[0]?.actor?.name).toBe("Ana")
  })

  test("a burst longer than a page starts over from the fresh one", () => {
    const old = data([page(["d", "c"], "x"), page(["a"])])
    const merged = mergeAuditHead(old, page(["h", "g", "f", "e"], "y"))
    expect(ids(merged)).toEqual([["h", "g", "f", "e"]])
    expect(merged?.pageParams).toEqual([null])
  })

  test("a list that was empty takes the fresh page", () => {
    const merged = mergeAuditHead(data([page([])]), page(["a"], "x"))
    expect(ids(merged)).toEqual([["a"]])
    expect(merged?.pages[0]?.nextCursor).toBe("x")
  })

  test("a row that committed late lands below one already seen", () => {
    const old = data([page(["e", "c", "b"], "x"), page(["a"])])
    // "d" was stamped before "e" but committed after it was read.
    const merged = mergeAuditHead(old, page(["e", "d", "c", "b"], "y"))
    expect(ids(merged)).toEqual([["e", "d", "c", "b"], ["a"]])
    expect(merged?.pages[0]?.nextCursor).toBe("x")
  })

  test("a known row deeper than the first page is not added twice", () => {
    const old = data([page(["f", "e"], "x"), page(["d", "c"])])
    const merged = mergeAuditHead(old, page(["f", "e", "d", "c"], "y"))
    expect(ids(merged)).toEqual([
      ["f", "e"],
      ["d", "c"],
    ])
  })

  test("a row older than everything loaded is left for its page", () => {
    const old = data([page(["f", "e"], "x")])
    const merged = mergeAuditHead(old, page(["f", "e", "b"], "y"))
    expect(ids(merged)).toEqual([["f", "e"]])
  })

  test("a list whose top was dropped stays put, or restarts on a visit", () => {
    const old = {
      pages: [page(["c", "b"], "x"), page(["a"])],
      pageParams: ["c1", "c2"],
    }
    expect(mergeAuditHead(old, page(["e", "d", "c"], "y"))).toBe(old)
    const restarted = mergeAuditHead(old, page(["e", "d", "c"], "y"), "restart")
    expect(ids(restarted)).toEqual([["e", "d", "c"]])
    expect(restarted?.pageParams).toEqual([null])
  })
})
