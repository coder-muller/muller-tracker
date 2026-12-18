import { describe, expect, test } from "bun:test"

import { branchOf, parsePr, prParts, slug, taskUrl } from "@/lib/tasks/links"

describe("parsePr", () => {
  test("takes a pull request link, with or without the scheme", () => {
    const url = "https://github.com/coder-muller/muller-tracker/pull/14"
    expect(parsePr(url)).toBe(url)
    expect(parsePr("github.com/coder-muller/muller-tracker/pull/14")).toBe(url)
    expect(parsePr(`  ${url}/files?diff=split  `)).toBe(url)
  })

  test("takes owner/repo#number", () => {
    expect(parsePr("coder-muller/muller-calendar#58")).toBe(
      "https://github.com/coder-muller/muller-calendar/pull/58"
    )
  })

  test("refuses everything else", () => {
    expect(parsePr("")).toBeNull()
    expect(parsePr("#58")).toBeNull()
    expect(parsePr("https://github.com/coder-muller/muller-tracker")).toBeNull()
    expect(parsePr("https://gitlab.com/a/b/pull/1")).toBeNull()
    expect(parsePr("fix the thing")).toBeNull()
  })
})

describe("prParts", () => {
  test("reads the repo and the number", () => {
    expect(prParts("https://github.com/a/b/pull/7")).toEqual({
      owner: "a",
      repo: "b",
      number: "7",
    })
    expect(prParts("not a link")).toBeNull()
  })
})

describe("branchOf", () => {
  test("is the lowercased key, the number and the slug of the title", () => {
    expect(branchOf("TRA", 5, "Melhorar a UI de anexar PR")).toBe(
      "tra-5-melhorar-a-ui-de-anexar-pr"
    )
  })

  test("drops accents and punctuation", () => {
    expect(slug("[MCP]: Ação rápida — não quebra!")).toBe(
      "mcp-acao-rapida-nao-quebra"
    )
  })

  test("cuts the slug at 40 characters without a trailing dash", () => {
    const out = slug("Poder anexar mais imagens editando uma tarefa existente")
    expect(out.length).toBeLessThanOrEqual(40)
    expect(out.endsWith("-")).toBe(false)
  })

  test("falls back to key and number when the title has no letters", () => {
    expect(branchOf("CAL", 14, "???")).toBe("cal-14")
  })
})

describe("taskUrl", () => {
  test("is the address the Trilho keeps in the URL", () => {
    expect(taskUrl("https://tracker.example", "TRA", 5)).toBe(
      "https://tracker.example/projects/TRA/5"
    )
  })
})
