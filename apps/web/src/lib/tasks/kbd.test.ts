import { describe, expect, test } from "bun:test"

import { isSymbolKey, parseKeys } from "@/lib/tasks/kbd"

describe("parseKeys", () => {
  test("gives every leading symbol its own cap", () => {
    expect(parseKeys("⌘⇧↵")).toEqual([["⌘", "⇧", "↵"]])
    expect(parseKeys("⌘⇧,")).toEqual([["⌘", "⇧", ","]])
  })

  test("keeps a word or a range as one cap", () => {
    expect(parseKeys("esc")).toEqual([["esc"]])
    expect(parseKeys("⌘1–9")).toEqual([["⌘", "1–9"]])
    expect(parseKeys("/")).toEqual([["/"]])
  })

  test("splits alternatives into groups", () => {
    expect(parseKeys("J / K")).toEqual([["J"], ["K"]])
  })

  test("returns nothing for an empty text", () => {
    expect(parseKeys("  ")).toEqual([])
  })
})

describe("isSymbolKey", () => {
  test("knows the symbols that are drawn smaller than letters", () => {
    expect(isSymbolKey("⌘")).toBe(true)
    expect(isSymbolKey("K")).toBe(false)
  })
})
