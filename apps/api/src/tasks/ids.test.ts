import { describe, expect, test } from "bun:test"

import { idTime, isId, newId } from "./ids"

describe("newId", () => {
  test("is a version 7 UUID", () => {
    const id = newId()
    expect(isId(id)).toBe(true)
    expect(id[14]).toBe("7")
    expect("89ab").toContain(id[19] ?? "")
  })

  test("never goes backwards, even for thousands of ids in one millisecond", () => {
    const now = Date.now()
    let previous = ""
    for (let index = 0; index < 20_000; index++) {
      const id = newId(now)
      expect(id > previous).toBe(true)
      previous = id
    }
  })

  test("carries its creation time", () => {
    const at = Date.now() + 5_000_000
    expect(idTime(newId(at)).getTime()).toBeGreaterThanOrEqual(at)
  })

  test("does not accept other strings", () => {
    expect(isId("nope")).toBe(false)
    expect(isId("019a28545-e63b-7001-ae73-573ce7b48598")).toBe(false)
    expect(isId(crypto.randomUUID().replace("-4", "-1"))).toBe(false)
  })
})
