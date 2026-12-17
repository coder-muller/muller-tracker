import { describe, expect, test } from "bun:test"

import { STREAM_MAX_AGE_MS } from "./constants"
import { streamMaxAge } from "./sse"

describe("streamMaxAge", () => {
  test("spreads the max age 20% either way", () => {
    expect(streamMaxAge(0)).toBe(12 * 60 * 1000)
    expect(streamMaxAge(0.5)).toBe(STREAM_MAX_AGE_MS)
    expect(streamMaxAge(1)).toBe(18 * 60 * 1000)
  })

  test("stays inside the window for any random value", () => {
    for (let i = 0; i < 100; i++) {
      const age = streamMaxAge()
      expect(age).toBeGreaterThanOrEqual(12 * 60 * 1000)
      expect(age).toBeLessThanOrEqual(18 * 60 * 1000)
    }
  })
})
