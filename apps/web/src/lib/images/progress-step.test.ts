import { describe, expect, it } from "bun:test"

import { progressStep } from "./progress-step"

describe("progressStep", () => {
  it("changes only every quarter", () => {
    expect([0, 10, 24].map(progressStep)).toEqual([0, 0, 0])
    expect([25, 49].map(progressStep)).toEqual([25, 25])
    expect([50, 74].map(progressStep)).toEqual([50, 50])
    expect([75, 99].map(progressStep)).toEqual([75, 75])
  })

  it("is 100 once everything is sent and never negative", () => {
    expect(progressStep(100)).toBe(100)
    expect(progressStep(120)).toBe(100)
    expect(progressStep(-5)).toBe(0)
  })
})
