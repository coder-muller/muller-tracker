import { describe, expect, test } from "bun:test"

import {
  encodeNotification,
  parseNotification,
  parseOrigin,
  type Notification,
} from "./message"

describe("notifications", () => {
  test("round-trip and stay tiny", () => {
    const change: Notification = {
      kind: "change",
      workspaceId: "sp_123",
      topics: ["workspace", "members", "me"],
      origin: "tab_abcdefgh",
      actorId: "user_1",
      userId: "user_1",
    }
    const raw = encodeNotification(change)
    expect(raw.length).toBeLessThan(300)
    expect(parseNotification(raw)).toEqual(change)
    expect(parseNotification(encodeNotification({ kind: "ping" }))).toEqual({
      kind: "ping",
    })
    expect(parseNotification(encodeNotification({ kind: "activity" }))).toEqual(
      { kind: "activity" }
    )
  })

  test("drops anything off-shape", () => {
    for (const raw of [
      "nope",
      "{}",
      '{"kind":"change","workspaceId":"s","topics":[]}',
      '{"kind":"change","workspaceId":"s","topics":["secrets"]}',
      '{"kind":"change","workspaceId":"s","topics":["members"],"origin":"a b"}',
      '{"kind":"revoke"}',
    ]) {
      expect(parseNotification(raw)).toBeNull()
    }
  })
})

describe("parseOrigin", () => {
  test("accepts short opaque ids only", () => {
    expect(parseOrigin("abcDEF123_-x")).toBe("abcDEF123_-x")
    expect(parseOrigin("short")).toBeUndefined()
    expect(parseOrigin("has space in it")).toBeUndefined()
    expect(parseOrigin("x".repeat(65))).toBeUndefined()
    expect(parseOrigin(undefined)).toBeUndefined()
    expect(parseOrigin("")).toBeUndefined()
  })
})
