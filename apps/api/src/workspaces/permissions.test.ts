import { describe, expect, test } from "bun:test"

import { hasOwnerRole } from "./permissions"

describe("roles", () => {
  test("detects the owner role", () => {
    expect(hasOwnerRole("owner")).toBe(true)
    expect(hasOwnerRole("member")).toBe(false)
    expect(hasOwnerRole("not-owner-x")).toBe(false)
  })
})
