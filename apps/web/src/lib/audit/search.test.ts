import { describe, expect, test } from "bun:test"

import { parseAuditSearch } from "./search"

describe("parseAuditSearch", () => {
  test("keeps valid filters", () => {
    expect(
      parseAuditSearch({ risk: "high", domain: "member", actor: "u1" })
    ).toEqual({ risk: "high", domain: "member", actor: "u1" })
  })

  test("low risk is the same as none", () => {
    expect(parseAuditSearch({ risk: "low" })).toEqual({})
  })

  test("drops what it does not know, keeps the rest", () => {
    expect(
      parseAuditSearch({ risk: "extreme", domain: "invitation", actor: "" })
    ).toEqual({ domain: "invitation" })
    expect(parseAuditSearch({ domain: "nope", actor: 42 })).toEqual({
      actor: "42",
    })
    expect(parseAuditSearch({ risk: null, actor: ["a"] })).toEqual({})
  })

  test("actor is trimmed and capped at 100 characters", () => {
    expect(parseAuditSearch({ actor: "  u1 " })).toEqual({ actor: "u1" })
    expect(parseAuditSearch({ actor: "   " })).toEqual({})
    expect(parseAuditSearch({ actor: "agent:" })).toEqual({})
    expect(parseAuditSearch({ actor: " agent: " })).toEqual({})
    expect(parseAuditSearch({ actor: "agent:k1" })).toEqual({
      actor: "agent:k1",
    })
    expect(parseAuditSearch({ actor: "a".repeat(100) })).toEqual({
      actor: "a".repeat(100),
    })
    expect(parseAuditSearch({ actor: "a".repeat(101) })).toEqual({})
  })
})
