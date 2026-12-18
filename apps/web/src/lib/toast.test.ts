import { describe, expect, test } from "bun:test"

import {
  TOAST_DURATION,
  TOAST_ERROR_DURATION,
  toast,
  toastDuration,
} from "./toast"

describe("toastDuration", () => {
  test("what the call asks wins", () => {
    expect(toastDuration("success", 9000)).toBe(9000)
    expect(toastDuration("loading", 2000)).toBe(2000)
  })

  test("a loading toast stays until it is updated", () => {
    expect(toastDuration("loading")).toBe(Number.POSITIVE_INFINITY)
  })

  test("an error stays longer than the rest", () => {
    expect(toastDuration("default")).toBe(TOAST_DURATION)
    expect(toastDuration("success")).toBe(TOAST_DURATION)
    expect(toastDuration("error")).toBe(TOAST_ERROR_DURATION)
    expect(TOAST_ERROR_DURATION).toBeGreaterThan(TOAST_DURATION)
  })
})

describe("toast.error", () => {
  test("an empty message shows nothing", () => {
    expect(toast.error("")).toBeUndefined()
    expect(toast.withAction("", { kind: "error" })).toBeUndefined()
  })
})
