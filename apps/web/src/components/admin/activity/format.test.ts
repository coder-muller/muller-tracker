import { describe, expect, test } from "bun:test"

import {
  bucketLabel,
  bucketsOf,
  countLabel,
  deltaOf,
  isTickBoundary,
  monotone,
  niceTicks,
} from "./format"

const at = (y: number, m: number, d: number, h = 0) =>
  new Date(y, m, d, h).getTime()

describe("niceTicks", () => {
  test("small counts get whole-number ticks, never 0.5 or 2.5", () => {
    for (const max of [1, 2, 3, 7, 8, 25]) {
      const { top, ticks } = niceTicks(max)
      expect(top).toBeGreaterThanOrEqual(max)
      for (const tick of ticks) expect(Number.isInteger(tick)).toBe(true)
    }
  })

  test("the top tick always holds the highest value, so the line never leaves the chart", () => {
    for (const max of [1, 9, 10, 99, 312, 1234, 711_400]) {
      expect(niceTicks(max).top).toBeGreaterThanOrEqual(max)
    }
  })
})

describe("deltaOf", () => {
  test("a period with nothing before has no change to show instead of Infinity", () => {
    expect(deltaOf(10, 0)).toBeNull()
    expect(deltaOf(150, 100)).toBe(0.5)
  })
})

describe("monotone", () => {
  test("a curve through a spike never dips below the flat points around it", () => {
    // y grows downward: 100 is the baseline, so no control point may exceed it.
    const { segments } = monotone([
      [0, 100],
      [10, 100],
      [20, 20],
      [30, 100],
      [40, 100],
    ])
    for (const segment of segments) {
      const ys = segment
        .slice(1)
        .split(",")
        .map(Number)
        .filter((_, i) => i % 2 === 1)
      // Nor rises above the spike itself (y = 20).
      for (const y of ys) {
        expect(y).toBeLessThanOrEqual(100.05)
        expect(y).toBeGreaterThanOrEqual(19.95)
      }
    }
  })

  test("two points draw a straight line instead of reading a missing tangent", () => {
    expect(
      monotone([
        [0, 5],
        [10, 7],
      ])
    ).toEqual({ start: "M0.0,5.0", segments: ["L10.0,7.0"] })
  })
})

describe("labels", () => {
  test("a week that crosses a month names both months", () => {
    const bucket = { start: at(2026, 2, 30), end: at(2026, 3, 6), count: 1 }
    expect(bucketLabel(bucket, "week")).toContain("mar.")
    expect(bucketLabel(bucket, "week")).toContain("abr.")
  })

  test("the last hour of a day reads 24h, not 0h", () => {
    const bucket = {
      start: at(2026, 11, 9, 23),
      end: at(2026, 11, 10),
      count: 1,
    }
    expect(bucketLabel(bucket, "hour")).toMatch(/23h–24h$/)
  })

  test("the yearly axis labels the week holding the 1st, even when it starts the month before", () => {
    // Mon 29 Jun to Sun 5 Jul holds 1 Jul; the next week does not.
    const holding = { start: at(2026, 5, 29), end: at(2026, 6, 6), count: 0 }
    const after = { start: at(2026, 6, 6), end: at(2026, 6, 13), count: 0 }
    expect(isTickBoundary(holding, "year")).toBe(true)
    expect(isTickBoundary(after, "year")).toBe(false)
  })
})

describe("bucketsOf", () => {
  test("the last bucket ends at the period's end and a missing count stays null", () => {
    const buckets = bucketsOf({ starts: [0, 10], end: 25, counts: [4] })
    expect(buckets).toEqual([
      { start: 0, end: 10, count: 4 },
      { start: 10, end: 25, count: null },
    ])
  })
})

describe("countLabel", () => {
  test("agrees in number with the metric's noun", () => {
    expect(countLabel("accounts", 1)).toBe("1 nova conta")
    expect(countLabel("accounts", 12)).toBe("12 novas contas")
    expect(countLabel("workspaces", 1)).toBe("1 workspace criado")
    expect(countLabel("invitations", 0)).toBe("0 convites enviados")
    expect(countLabel("active", 1_234)).toBe("1.234 pessoas ativas")
  })
})
