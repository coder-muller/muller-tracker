import { describe, expect, it } from "bun:test"
import { workspaceLogoUrl } from "api/workspaces-shared"

import { canStillUndo, resolveUndo } from "./undo"

describe("resolveUndo", () => {
  it("restores the replaced upload by its tmp key", () => {
    expect(resolveUndo("photo", "/api/images/a.webp", "tmp/a")).toEqual({
      type: "upload",
      key: "tmp/a",
    })
    expect(resolveUndo("logo", "/api/images/a.webp", "tmp/a")).toEqual({
      type: "upload",
      key: "tmp/a",
    })
  })

  it("rebuilds a drawn logo from its seed", () => {
    expect(resolveUndo("logo", workspaceLogoUrl("abcd1234"), null)).toEqual({
      type: "dice",
      seed: "abcd1234",
    })
  })

  it("never treats a photo as a drawn logo", () => {
    expect(resolveUndo("photo", workspaceLogoUrl("abcd1234"), null)).toEqual({
      type: "none",
    })
  })

  it("removes again when there was no image", () => {
    expect(resolveUndo("photo", null, null)).toEqual({ type: "remove" })
    expect(resolveUndo("logo", null, null)).toEqual({ type: "remove" })
  })

  it("has no way back for an old pasted address", () => {
    expect(resolveUndo("logo", "https://example.com/logo.png", null)).toEqual({
      type: "none",
    })
  })

  it("prefers the tmp key over the seed", () => {
    expect(resolveUndo("logo", workspaceLogoUrl("abcd1234"), "tmp/x")).toEqual({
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
