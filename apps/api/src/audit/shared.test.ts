import { describe, expect, test } from "bun:test"

import {
  actionsAtLeast,
  compareRisk,
  domainOf,
  isAuditAction,
  riskOf,
} from "./shared"

describe("audit actions", () => {
  test("recognizes only cataloged actions", () => {
    expect(isAuditAction("workspace.create")).toBe(true)
    expect(isAuditAction("workspace.explode")).toBe(false)
    expect(isAuditAction("toString")).toBe(false)
    expect(isAuditAction(3)).toBe(false)
  })

  test("an unknown action reads as low risk and no domain", () => {
    expect(riskOf("nope.nothing")).toBe("low")
    expect(domainOf("nope.nothing")).toBeNull()
  })
})

describe("risk filters", () => {
  test("medium includes medium and high, never low", () => {
    const medium = actionsAtLeast("medium")
    expect(medium).toContain("workspace.update")
    expect(medium).toContain("member.remove")
    expect(medium).not.toContain("workspace.create")
  })

  test("orders risks", () => {
    expect(compareRisk("low", "high")).toBeLessThan(0)
    expect(compareRisk("high", "low")).toBeGreaterThan(0)
    expect(compareRisk("medium", "medium")).toBe(0)
  })
})
