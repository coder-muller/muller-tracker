import { describe, expect, test } from "bun:test"

import { ownerLabelOf } from "./db"

describe("ownerLabelOf", () => {
  test("the owner reads as Dono until the workspace renames it", () => {
    expect(ownerLabelOf(null)).toBe("Dono")
    expect(ownerLabelOf(undefined)).toBe("Dono")
    expect(ownerLabelOf("  ")).toBe("Dono")
    expect(ownerLabelOf("Sócio")).toBe("Sócio")
  })
})
