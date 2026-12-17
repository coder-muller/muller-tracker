import { describe, expect, test } from "bun:test"

import { createOrigin, realtimeOrigin } from "@/lib/realtime/origin"

// Mirrors ORIGIN_PATTERN in apps/api/src/realtime/message.ts.
const ORIGIN_PATTERN = /^[A-Za-z0-9_-]{8,64}$/

describe("createOrigin", () => {
  test("is 32 hex chars accepted by the server pattern", () => {
    expect(createOrigin()).toMatch(/^[0-9a-f]{32}$/)
    expect(ORIGIN_PATTERN.test(realtimeOrigin)).toBe(true)
  })

  test("pads small bytes and differs between calls", () => {
    expect(createOrigin((bytes) => bytes.fill(1))).toBe("01".repeat(16))
    expect(createOrigin()).not.toBe(createOrigin())
  })
})
