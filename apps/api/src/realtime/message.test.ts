import { describe, expect, test } from "bun:test"

import {
  encodeNotification,
  parseNotification,
  parseOrigin,
  type Notification,
} from "./message"

describe("notifications", () => {
  test("round-trip and stay tiny", () => {
    const all: Notification[] = [
      {
        kind: "change",
        workspaceId: "ws_123",
        topics: ["workspace", "members", "invitations"],
        origin: "tab_abcdefgh",
        actorId: "user_1",
        userId: "user_1",
      },
      {
        kind: "user",
        userId: "user_1",
        topics: ["workspaces", "session", "invitations", "account", "security"],
        origin: "tab_abcdefgh",
        actorId: "user_1",
      },
      { kind: "revoke", workspaceId: "ws_123", userId: "user_1" },
      { kind: "revoke-user", userId: "user_1" },
      { kind: "activity" },
      { kind: "ping" },
    ]
    for (const notification of all) {
      const raw = encodeNotification(notification)
      expect(raw.length).toBeLessThan(300)
      expect(parseNotification(raw)).toEqual(notification)
    }
  })

  test("drops anything off-shape", () => {
    for (const raw of [
      "nope",
      "{}",
      '{"kind":"change","workspaceId":"w","topics":[]}',
      '{"kind":"change","workspaceId":"w","topics":["secrets"]}',
      // A user topic is not a workspace topic, and the other way around.
      '{"kind":"change","workspaceId":"w","topics":["account"]}',
      '{"kind":"user","userId":"u","topics":["members"]}',
      '{"kind":"user","topics":["account"]}',
      '{"kind":"change","workspaceId":"w","topics":["members"],"origin":"a b"}',
      '{"kind":"revoke"}',
      '{"kind":"revoke-user"}',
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
