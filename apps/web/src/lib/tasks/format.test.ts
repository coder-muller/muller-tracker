import { describe, expect, test } from "bun:test"

import {
  describeEvent,
  normalizePrUrl,
  prNumber,
  relativeTime,
  suggestProjectKey,
} from "@/lib/tasks/format"
import type { TaskEvent } from "@/lib/tasks/shared"

describe("suggestProjectKey", () => {
  test("takes the initials of several words", () => {
    expect(suggestProjectKey("Müller Calendar")).toBe("MC")
    expect(suggestProjectKey("CGM Service Core Plus")).toBe("CSCP")
  })

  test("takes the first letters of a single word", () => {
    expect(suggestProjectKey("Tracker")).toBe("TRA")
    expect(suggestProjectKey("Ab")).toBe("AB")
  })

  test("gives nothing for a name without letters", () => {
    expect(suggestProjectKey("123")).toBe("")
  })
})

describe("relativeTime", () => {
  const now = Date.parse("2026-06-10T12:00:00Z")
  const ago = (ms: number) => new Date(now - ms).toISOString()

  test("reads like a person", () => {
    expect(relativeTime(ago(10_000), now)).toBe("agora")
    expect(relativeTime(ago(12 * 60_000), now)).toBe("há 12 min")
    expect(relativeTime(ago(3 * 3_600_000), now)).toBe("há 3 h")
    expect(relativeTime(ago(30 * 3_600_000), now)).toBe("ontem")
    expect(relativeTime(ago(4 * 86_400_000), now)).toBe("há 4 dias")
  })
})

describe("describeEvent", () => {
  const base: TaskEvent = {
    id: "1",
    actorType: "user",
    actorName: "Ana",
    actorAvatar: null,
    actorClient: null,
    kind: "status",
    body: null,
    data: { from: "doing", to: "review" },
    createdAt: "2026-06-10T12:00:00Z",
  }

  test("names the status moved to", () => {
    expect(describeEvent(base)).toBe("moveu para Para revisar")
    const edit = { ...base, kind: "edited" as const }
    expect(describeEvent({ ...edit, data: null })).toBe("editou a tarefa")
    expect(
      describeEvent({
        ...edit,
        data: {
          fields: ["title", "description"],
          previous: { title: "Antigo" },
        },
      })
    ).toBe('editou o título (era "Antigo"), a descrição')
  })

  test("a task created with prints says how many", () => {
    const created = { ...base, kind: "created", data: null } as const
    expect(describeEvent(created)).toBe("criou a tarefa")
    expect(describeEvent({ ...created, data: { count: 1 } })).toBe(
      "criou a tarefa com 1 print"
    )
    expect(describeEvent({ ...created, data: { count: 3 } })).toBe(
      "criou a tarefa com 3 prints"
    )
  })

  test("a return with a comment says so", () => {
    expect(
      describeEvent({
        ...base,
        body: "Falta o teste",
        data: { from: "review", to: "todo", returned: true },
      })
    ).toBe("devolveu a tarefa com um comentário")
  })
})

describe("prNumber", () => {
  test("reads the number of a GitHub pull request link", () => {
    expect(prNumber("https://github.com/coder-muller/tracker/pull/62")).toBe(
      "62"
    )
    expect(prNumber(" https://github.com/a/b/pull/7/files ")).toBeNull()
  })

  test("refuses anything else", () => {
    expect(prNumber("http://github.com/a/b/pull/7")).toBeNull()
    expect(prNumber("https://example.com/a/b/pull/7")).toBeNull()
    expect(prNumber("https://github.com/a/b/issues/7")).toBeNull()
  })
})

describe("normalizePrUrl", () => {
  test("accepts the short form the error message suggests", () => {
    expect(normalizePrUrl("github.com/org/repo/pull/12")).toBe(
      "https://github.com/org/repo/pull/12"
    )
  })
  test("drops the scheme variants, www and anything after the number", () => {
    expect(
      normalizePrUrl(" http://www.github.com/a/b/pull/7/files?diff=split ")
    ).toBe("https://github.com/a/b/pull/7")
  })
  test("refuses links that are not pull requests", () => {
    expect(normalizePrUrl("https://github.com/a/b/issues/7")).toBeNull()
    expect(normalizePrUrl("https://gitlab.com/a/b/pull/7")).toBeNull()
  })
})
