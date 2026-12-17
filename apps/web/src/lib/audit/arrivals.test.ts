import { describe, expect, test } from "bun:test"

import { trackArrivals } from "./arrivals"

describe("trackArrivals", () => {
  test("the first load has no arrivals", () => {
    const state = trackArrivals(null, "all", ["c", "b", "a"])
    expect([...state.known]).toEqual(["c", "b", "a"])
    expect(state.fresh.size).toBe(0)
  })

  test("rows loaded at the bottom are not arrivals", () => {
    const first = trackArrivals(null, "all", ["c", "b"])
    const next = trackArrivals(first, "all", ["c", "b", "a", "z"])
    expect(next.fresh.size).toBe(0)
    expect(next.known.has("z")).toBe(true)
  })

  test("arrivals and a load more in one refetch", () => {
    const first = trackArrivals(null, "all", ["c", "b"])
    const next = trackArrivals(first, "all", ["d", "c", "b", "a"])
    expect([...next.fresh]).toEqual(["d"])
  })

  test("an arrival stays an arrival on later refetches", () => {
    const first = trackArrivals(null, "all", ["a"])
    const second = trackArrivals(first, "all", ["b", "a"])
    const third = trackArrivals(second, "all", ["b", "a"])
    expect(third).toBe(second)
    expect([...third.fresh]).toEqual(["b"])
  })

  test("the first rows of a list that was empty are arrivals", () => {
    const first = trackArrivals(null, "all", [])
    const next = trackArrivals(first, "all", ["a"])
    expect([...next.fresh]).toEqual(["a"])
  })

  test("another filter starts over", () => {
    const first = trackArrivals(null, "all", ["b", "a"])
    const next = trackArrivals(first, "high", ["z", "b"])
    expect(next.key).toBe("high")
    expect(next.fresh.size).toBe(0)
    expect([...next.known]).toEqual(["z", "b"])
  })

  test("a burst of rows is a catch-up, not a stack of animations", () => {
    const first = trackArrivals(null, "all", ["a"])
    const burst = trackArrivals(first, "all", ["e", "d", "c", "b", "a"])
    expect(burst.fresh.size).toBe(0)
    expect(burst.known.size).toBe(5)
    const few = trackArrivals(first, "all", ["d", "c", "b", "a"])
    expect(few.fresh.size).toBe(3)
  })
})
