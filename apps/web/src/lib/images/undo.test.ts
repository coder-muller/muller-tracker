import { describe, expect, it } from "bun:test"

import { canStillUndo, resolveUndo } from "./undo"

describe("resolveUndo", () => {
  it("restores the replaced upload by its tmp key", () => {
    expect(resolveUndo("/api/images/a.webp", "tmp/a")).toEqual({
      type: "upload",
      key: "tmp/a",
    })
  })

  it("removes again when there was no image", () => {
    expect(resolveUndo(null, null)).toEqual({ type: "remove" })
  })

  it("has no way back for an old pasted address", () => {
    expect(resolveUndo("https://example.com/logo.png", null)).toEqual({
      type: "none",
    })
  })

  it("prefers the tmp key over everything else", () => {
    expect(resolveUndo("https://example.com/logo.png", "tmp/x")).toEqual({
      type: "upload",
      key: "tmp/x",
    })
  })
})

describe("canStillUndo", () => {
  it("allows the undo while the field holds what the change produced", () => {
    expect(canStillUndo("/api/images/b.webp", "/api/images/b.webp")).toBe(true)
    expect(canStillUndo(null, null)).toBe(true)
  })

  it("refuses it once a newer change replaced the value", () => {
    expect(canStillUndo("/api/images/c.webp", "/api/images/b.webp")).toBe(false)
    expect(canStillUndo(null, "/api/images/b.webp")).toBe(false)
    expect(canStillUndo("/api/images/b.webp", null)).toBe(false)
  })
})
