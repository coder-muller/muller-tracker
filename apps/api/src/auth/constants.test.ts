import { describe, expect, test } from "bun:test"

import { isStrongPassword } from "./constants"

describe("isStrongPassword", () => {
  test("needs an uppercase letter and a digit", () => {
    expect(isStrongPassword("Senha-forte-1")).toBe(true)
    expect(isStrongPassword("Ágil-2026")).toBe(true)
    expect(isStrongPassword("senha-forte-1")).toBe(false)
    expect(isStrongPassword("Senha-forte")).toBe(false)
  })
})
