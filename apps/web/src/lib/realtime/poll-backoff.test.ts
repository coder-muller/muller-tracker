import { describe, expect, test } from "bun:test"

import { pollDelay } from "@/lib/realtime/poll-backoff"

describe("pollDelay", () => {
  test("starts at 30s, doubles and stops at the cap", () => {
    expect([0, 1, 2, 3, 10].map(pollDelay)).toEqual([
      30_000, 60_000, 120_000, 120_000, 120_000,
    ])
  })
})
