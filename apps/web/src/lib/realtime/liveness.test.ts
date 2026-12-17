import { describe, expect, test } from "bun:test"

import { HEARTBEAT_MS, STALE_MS } from "@/lib/realtime/constants"
import {
  isStreamStale,
  shouldReconnectOnVisible,
} from "@/lib/realtime/liveness"

describe("isStreamStale", () => {
  test("tolerates one missed heartbeat, not two", () => {
    expect(isStreamStale(HEARTBEAT_MS, 0)).toBe(false)
    expect(isStreamStale(STALE_MS, 0)).toBe(false)
    expect(isStreamStale(STALE_MS + 1, 0)).toBe(true)
    expect(STALE_MS).toBeGreaterThan(2 * HEARTBEAT_MS)
  })
})

describe("shouldReconnectOnVisible", () => {
  test("only after a long hidden period", () => {
    expect(shouldReconnectOnVisible(null, 100_000, 0)).toBe(false)
    expect(shouldReconnectOnVisible(50_000, 100_000, 0)).toBe(false)
    expect(shouldReconnectOnVisible(0, 60_000, 0)).toBe(false)
  })

  test("only when the stream also went quiet", () => {
    const now = 200_000
    expect(shouldReconnectOnVisible(0, now, now - HEARTBEAT_MS)).toBe(false)
    expect(shouldReconnectOnVisible(0, now, now - STALE_MS - 1)).toBe(true)
  })
})
