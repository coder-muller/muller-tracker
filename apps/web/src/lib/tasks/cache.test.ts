import { describe, expect, test } from "bun:test"

import { mergeEventsHead, type EventsData } from "@/lib/tasks/cache"
import type { TaskEvent, TaskEventsPage } from "@/lib/tasks/shared"

function event(id: string): TaskEvent {
  return {
    id,
    actorType: "user",
    actorName: "Ana",
    actorAvatar: null,
    actorClient: null,
    kind: "comment",
    body: id,
    data: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  }
}

function page(ids: string[], nextCursor: string | null): TaskEventsPage {
  return { items: ids.map(event), nextCursor }
}

function data(...pages: TaskEventsPage[]): EventsData {
  return { pages, pageParams: pages.map(() => undefined) }
}

const ids = (value: EventsData) =>
  value.pages.map((item) => item.items.map((entry) => entry.id))

describe("mergeEventsHead", () => {
  test("starts from the fresh page when nothing was cached", () => {
    const merged = mergeEventsHead(undefined, page(["c", "b"], null))
    expect(ids(merged)).toEqual([["c", "b"]])
  })

  test("puts new entries on top and keeps the pages already read", () => {
    const cached = data(page(["d", "c"], "c"), page(["b", "a"], null))
    const merged = mergeEventsHead(cached, page(["e", "d", "c"], "c"))
    expect(ids(merged)).toEqual([
      ["e", "d", "c"],
      ["b", "a"],
    ])
  })

  test("keeps what the first page held beyond the fresh one", () => {
    const cached = data(page(["d", "c", "b"], "b"), page(["a"], null))
    const merged = mergeEventsHead(cached, page(["f", "e", "d"], "d"))
    expect(ids(merged)).toEqual([["f", "e", "d", "c", "b"], ["a"]])
    expect(merged.pages[0]?.nextCursor).toBe("b")
  })

  test("drops optimistic entries once the real ones arrive", () => {
    const cached = data(page(["tmp-1", "c"], "c"))
    const merged = mergeEventsHead(cached, page(["d", "c"], null))
    expect(ids(merged)).toEqual([["d", "c"]])
  })

  test("starts over when more arrived than a page holds", () => {
    const cached = data(page(["b", "a"], null))
    const merged = mergeEventsHead(cached, page(["z", "y"], "y"))
    expect(ids(merged)).toEqual([["z", "y"]])
  })
})
